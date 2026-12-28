// Worker-only adapter to the hash-pinned PDF.js parser. Never call a generic
// file-spec decoder here. Its getBytes() grows until EOF, even on corrupt data.
const limit = 16 * 1024 * 1024;
const maxFiles = 128;

function requireValid(ok) {
  if (!ok) throw new Error('Invalid PDF attachment');
}

function boundedText(value, decode) {
  if (value == null) return '';
  requireValid(typeof value === 'string' && value.length <= 1026);
  const text = decode(value, true);
  requireValid(text.length <= 512);
  return text;
}

// EmbeddedFiles is a name tree, not a filename index. Keep same-name entries
// separate and deduplicate catalog /AF references to the same file spec.
function directory(catalog, xref, { Dict, Ref }) {
  const files = [];
  const seen = new Set();
  const names = catalog.get('Names');
  requireValid(names == null || names instanceof Dict);
  const pending =
    names instanceof Dict && names.has('EmbeddedFiles')
      ? [names.getRaw('EmbeddedFiles')]
      : [];
  for (const ref of pending) {
    const node = xref.fetchIfRef(ref);
    requireValid(node instanceof Dict && !seen.has(node));
    seen.add(node);
    if (node.has('Kids')) {
      const kids = node.get('Kids');
      requireValid(
        !node.has('Names') &&
          Array.isArray(kids) &&
          kids.length <= 256 - pending.length,
      );
      pending.push(...kids);
      continue;
    }
    const pairs = node.get('Names');
    requireValid(
      Array.isArray(pairs) &&
        pairs.length % 2 === 0 &&
        pairs.length / 2 <= maxFiles - files.length,
    );
    for (let i = 0; i < pairs.length; i += 2) {
      const key = xref.fetchIfRef(pairs[i]);
      requireValid(typeof key === 'string' && key.length <= 1026);
      files.push(pairs[i + 1]);
    }
  }
  const associated = catalog.get('AF') ?? [];
  requireValid(Array.isArray(associated) && associated.length <= maxFiles);
  for (const file of associated) {
    if (!(file instanceof Ref && files.includes(file))) {
      requireValid(files.length < maxFiles);
      files.push(file);
    }
  }
  return files;
}

function inflate(data, { Stream, FlateStream }) {
  requireValid(data.length >= 8);
  // DecodeStream doubles buffers. Both the initial capacity and ceiling are
  // powers of two. Stop even a single huge DEFLATE block before allocation.
  class BoundedFlate extends FlateStream {
    ensureBuffer(size) {
      if (size > limit) throw new Error('PDF attachment expansion limit');
      return super.ensureBuffer(size);
    }
  }
  const stream = new Stream(data, 0, data.length - 4);
  const decoder = new BoundedFlate(stream, 0);
  decoder.glitchpadStrict = true;
  const bytes = decoder.getBytes();
  requireValid(stream.pos === stream.end && decoder.codeSize < 8);
  // The upstream page decoder accepts partial image data. Export requires a
  // complete zlib payload and a matching Adler-32 trailer.
  let a = 1,
    b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  requireValid(
    new DataView(data.buffer, data.byteOffset + data.length - 4, 4).getUint32(
      0,
    ) ===
      b * 65536 + a,
  );
  return bytes;
}

function inspect(entry, xref, pdf, file, selected) {
  const {
    Dict,
    Ref,
    Lexer,
    Stream,
    Parser,
    FileSpec,
    isCmd,
    isName,
    stringToPDFString,
  } = pdf;
  const spec = xref.fetchIfRef(entry);
  requireValid(spec instanceof Dict);
  file.filename = boundedText(
    FileSpec.pickPlatformItem(spec),
    stringToPDFString,
  );
  file.description = boundedText(spec.get('Desc'), stringToPDFString);
  if (xref.encrypt) {
    file.status = 'encrypted';
    return;
  }
  const ref = FileSpec.pickPlatformItem(spec.get('EF'), true);
  requireValid(ref instanceof Ref);
  const record = xref.getEntry(ref.num);
  requireValid(record?.uncompressed && record.gen === ref.gen);
  // Read only the stream dictionary, never construct a PDF filter chain while
  // listing files. The parser stops on the stream token with allowStreams off.
  const start = xref.stream.start + record.offset;
  requireValid(start >= 0 && start < xref.stream.end);
  const header = xref.stream.getByteRange(
    start,
    Math.min(start + 65536, xref.stream.end),
  );
  const lexer = new Lexer(new Stream(header, 0, header.length));
  const parser = new Parser({ lexer, xref });
  requireValid(
    parser.getObj() === ref.num &&
      parser.getObj() === ref.gen &&
      isCmd(parser.getObj(), 'obj'),
  );
  const dict = parser.getObj();
  requireValid(dict instanceof Dict && isCmd(parser.buf2, 'stream'));
  lexer.skipToNextLine();
  requireValid(lexer.currentChar >= 0);
  const offset = start + lexer.stream.pos - 1;
  const length = dict.get('Length');
  requireValid(
    Number.isSafeInteger(length) &&
      length >= 0 &&
      length <= xref.stream.end - offset,
  );
  const subtype = dict.get('Subtype')?.name;
  if (typeof subtype === 'string' && subtype.length <= 512) file.type = subtype;
  const params = dict.get('Params');
  const size = params instanceof Dict ? params.get('Size') : null;
  requireValid(size == null || (Number.isSafeInteger(size) && size >= 0));
  const filters = dict.get('Filter');
  const filter =
    Array.isArray(filters) && filters.length === 1 ? filters[0] : filters;
  const flate = isName(filter, 'FlateDecode') || isName(filter, 'Fl');
  file.size = size ?? (filter == null ? length : null);
  if (length > limit || file.size > limit) {
    file.status = 'limited';
    return;
  }
  if (
    dict.has('F') ||
    dict.has('DP') ||
    dict.has('DecodeParms') ||
    (filter != null && !flate)
  ) {
    file.status = isName(filter, 'Crypt') ? 'encrypted' : 'unsupported';
    return;
  }
  if (!flate) requireValid(size == null || length === size);
  file.status = 'available';
  if (!selected) return;
  const end = offset + length;
  const trailer = xref.stream.getByteRange(
    end,
    Math.min(end + 12, xref.stream.end),
  );
  requireValid(
    /^(?:\r\n?|\n)?endstream(?:\s|$)/.test(String.fromCharCode(...trailer)),
  );
  const data = xref.stream.getByteRange(offset, end);
  const bytes = flate ? inflate(data, pdf) : data;
  requireValid(file.size == null || bytes.length === file.size);
  // Isolate the returned buffer from the source PDF and decoder spare capacity.
  return Uint8Array.from(bytes);
}

export function pdfAttachmentCatalog(catalog, xref, id, pdf) {
  const entries = directory(catalog, xref, pdf);
  const result = new Map();
  for (const [index, entry] of entries.entries()) {
    const key = 'file-' + index;
    if (id !== undefined && key !== id) continue;
    const file = {
      filename: '',
      description: '',
      type: null,
      size: null,
      status: 'malformed',
    };
    try {
      const content = inspect(entry, xref, pdf, file, id !== undefined);
      if (id !== undefined) return content ?? null;
    } catch (error) {
      // Let PDF.js request a missing range and retry the whole operation.
      if (error instanceof pdf.MissingDataException || id !== undefined)
        throw error;
      file.status = 'malformed';
    }
    result.set(key, file);
  }
  return result.size ? result : null;
}
