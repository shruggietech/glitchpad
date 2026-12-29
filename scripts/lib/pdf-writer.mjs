// One request per worker. Only vetted, hash-pinned PDF.js internals are passed
// by pdf-worker-compatibility.mjs. Never pass parser messages to the WebView.
import { editMark, inspectMarks } from './pdf-marks.mjs';
import { inspectFields, editField } from './pdf-forms.mjs';
class Refusal extends Error {}
function requirePdf(valid, code = 'unsupported') {
  if (!valid) throw new Refusal(code);
}
const maxPages = 10000;
function writerBudget(limit) {
  let decoded = 0,
    written = 0,
    objects = 0;
  return {
    decode(size) {
      requirePdf((decoded += size) <= limit, 'size');
    },
    append(parts) {
      for (const part of parts)
        requirePdf((written += part.length) <= limit, 'size');
    },
    output(size) {
      requirePdf(size > 0 && size <= limit && decoded <= limit, 'size');
    },
    visit() {
      requirePdf(++objects <= 500000, 'size');
    },
  };
}
function allowed(dict, keys) {
  for (const key of dict.getKeys()) requirePdf(keys.includes(key));
}
function inspectGraph(root, doc, pdf) {
  const { Dict, Ref, BaseStream, budget } = pdf;
  const seen = new Set();
  const pageRefs = new Set();
  const pageWidgets = new Set();
  function visit(value, depth) {
    budget.visit();
    requirePdf(depth <= 128, 'size');
    if (value instanceof Ref) {
      if (seen.has(value)) return;
      seen.add(value);
      const obj = doc.xref.fetch(value);
      requirePdf(obj != null);
      if (obj instanceof Dict && obj.get('Type')?.name === 'Page') {
        pageRefs.add(value);
        for (const entry of obj.get('Annots') ?? []) {
          const annot = doc.xref.fetchIfRef(entry);
          requirePdf(
            annot instanceof Dict &&
              (!annot.has('P') || annot.getRaw('P') === value),
            'relationship',
          );
          if (annot.get('Subtype')?.name === 'Widget') pageWidgets.add(entry);
        }
      }
      visit(obj, depth + 1);
    } else if (Array.isArray(value)) {
      for (const child of value) visit(child, depth + 1);
    } else if (value instanceof Dict || value instanceof BaseStream) {
      const dict = value instanceof Dict ? value : value.dict;
      requirePdf(
        dict.get('FT')?.name !== 'Sig' &&
          dict.get('Type')?.name !== 'Sig' &&
          !dict.has('ByteRange'),
        'protected',
      );
      requirePdf(!dict.has('AA') && !dict.has('JS') && !dict.has('XFA'));
      if (dict.get('Subtype')?.name === 'Image') {
        const pixels = dict.get('Width') * dict.get('Height');
        requirePdf(
          Number.isSafeInteger(pixels) && pixels > 0 && pixels <= 16000000,
          'size',
        );
      }
      for (const child of dict.getRawValues()) visit(child, depth + 1);
    }
  }
  visit(root, 0);
  requirePdf(pageRefs.size === doc.numPages, 'relationship');
  // Editing must not detach a form field from its page, including orphaned
  // widgets which the reader might otherwise repair silently while rendering.
  const fields = new Set();
  function field(ref, parent) {
    requirePdf(ref instanceof Ref && !fields.has(ref), 'relationship');
    fields.add(ref);
    const dict = doc.xref.fetch(ref);
    requirePdf(dict.getRaw('Parent') === parent, 'relationship');
    if (dict.get('Subtype')?.name === 'Widget') {
      requirePdf(pageWidgets.delete(ref), 'relationship');
    } else {
      const children = dict.get('Kids');
      requirePdf(Array.isArray(children) && children.length, 'relationship');
      for (const child of children) field(child, ref);
    }
  }
  for (const ref of doc.catalog.acroForm?.get('Fields') ?? []) field(ref);
  requirePdf(!pageWidgets.size, 'relationship');
}
async function openPdf(source, id, pdf) {
  const manager = new pdf.LocalPdfManager({
    source,
    docId: String(id),
    enableXfa: false,
    evaluatorOptions: {
      useWasm: false,
      ignoreErrors: false,
      isEvalSupported: false,
    },
  });
  await manager.initDocument(false);
  const doc = manager.pdfDocument,
    root = doc.xref.getCatalogObj();
  requirePdf(/^1\.[0-7]$/.test(doc.version));
  requirePdf(
    !doc.xref.trailer.has('Encrypt') && !root.has('Perms'),
    'protected',
  );
  requirePdf(
    Number.isSafeInteger(doc.numPages) &&
      doc.numPages > 0 &&
      doc.numPages <= maxPages,
    'size',
  );
  allowed(root, [
    'Type',
    'Version',
    'Pages',
    'Names',
    'Dests',
    'PageLabels',
    'Outlines',
    'AcroForm',
    'StructTreeRoot',
    'MarkInfo',
    'Lang',
    'PageMode',
    'PageLayout',
    'Metadata',
    'ViewerPreferences',
  ]);
  if (root.has('Names')) allowed(root.get('Names'), ['Dests', 'EmbeddedFiles']);
  if (root.get('AcroForm')?.has('SigFlags')) throw new Refusal('protected');
  if (root.has('AcroForm'))
    allowed(root.get('AcroForm'), [
      'Fields',
      'NeedAppearances',
      'DA',
      'DR',
      'Q',
    ]);
  inspectGraph(root, doc, pdf);
  if (root.has('Metadata')) {
    const metadata = root.get('Metadata');
    requirePdf(
      metadata instanceof pdf.BaseStream &&
        metadata.dict.get('Subtype')?.name === 'XML',
    );
    allowed(metadata.dict, ['Length', 'Subtype', 'Type']);
    metadata.reset();
    const bytes = metadata.getBytes();
    requirePdf(bytes.length <= 1024 * 1024, 'size');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    requirePdf(!/pdf(?:a|ua|x|vt)(?:id|version)|pdfx:|\u0000/i.test(text));
  }
  if (root.has('PageLabels')) {
    for (const [, dict] of doc.catalog.rawPageLabels) {
      requirePdf(
        (dict.get('St') ?? 1) <= maxPages &&
          (dict.get('P')?.length ?? 0) <= 256,
        'size',
      );
    }
    requirePdf(
      doc.catalog.pageLabels?.every((label) => label.length <= 128),
      'size',
    );
  }
  if (root.has('Outlines')) requirePdf(doc.catalog.documentOutlineForEditor);
  if (root.has('StructTreeRoot')) requirePdf(doc.catalog.structTreeRoot);
  return doc;
}

function plan(docs, command) {
  const [primary, ...imports] = docs;
  let result;
  if (command.op === 'insert') {
    result = Array.from({ length: primary.numPages }, (_, i) => i);
    requirePdf(
      imports.length &&
        Number.isInteger(command.before) &&
        command.before >= 0 &&
        command.before <= result.length,
    );
  } else {
    requirePdf(
      ['arrange', 'export'].includes(command.op) &&
        command.pages.length &&
        new Set(command.pages).size === command.pages.length,
    );
    result = command.pages;
    for (const index of result)
      requirePdf(
        Number.isSafeInteger(index) && index >= 0 && index < primary.numPages,
      );
  }
  const imported = imports.reduce((n, d) => n + d.numPages, 0);
  requirePdf(result.length + imported <= maxPages, 'size');
  const slots = new Map(
    result.map((i, j) => [
      i,
      imported && j >= command.before ? j + imported : j,
    ]),
  );
  const includePages = [...result].sort((a, b) => a - b);
  const infos = [
    {
      document: primary,
      includePages,
      pageIndices: includePages.map((i) => slots.get(i)),
    },
  ];
  let next = command.before;
  for (const document of imports) {
    infos.push({
      document,
      pageIndices: Array.from({ length: document.numPages }, () => next++),
    });
  }
  return infos;
}

// Compare source graph with the reopened staged objects, following paired
// references once. Never accept an edge to a removed page or orphan widget.
function compareObjects(doc, output, mapping, renamed, pdf) {
  const { Ref, Name, Dict, BaseStream } = pdf;
  const visited = new Map();
  function compare(a, b, depth = 0) {
    pdf.budget.visit();
    requirePdf(depth < 128, 'size');
    if (a instanceof Ref && mapping.has(a)) {
      requirePdf(mapping.get(a) === b, 'relationship');
      return;
    }
    const left = doc.xref.fetchIfRef(a),
      right = output.xref.fetchIfRef(b);
    if (left === right) return;
    if (left instanceof Name) {
      requirePdf(left.name === right?.name);
      return;
    }
    if (Array.isArray(left)) {
      requirePdf(
        Array.isArray(right) && left.length === right.length,
        'relationship',
      );
      for (let i = 0; i < left.length; i++)
        compare(left[i], right[i], depth + 1);
      return;
    }
    if (left instanceof BaseStream) {
      requirePdf(right instanceof BaseStream);
      const x = left.getOriginalStream(),
        y = right.getOriginalStream();
      x.reset();
      y.reset();
      const source = x.getBytes(),
        staged = y.getBytes();
      requirePdf(
        source.length === staged.length &&
          source.every((byte, i) => byte === staged[i]),
      );
      compare(x.dict, y.dict, depth + 1);
      return;
    }
    requirePdf(
      left instanceof Dict &&
        right instanceof Dict &&
        left.get('Type')?.name !== 'Page',
      'relationship',
    );
    if (visited.get(left) === right) return;
    visited.set(left, right);
    for (const [key, value] of left.getRawEntries()) {
      if (key === 'StructParents' || key === 'StructParent') {
        requirePdf(Number.isInteger(right.get(key)), 'relationship');
        continue;
      }
      if (
        (key === 'Dest' || (key === 'D' && left.get('S')?.name === 'GoTo')) &&
        typeof value === 'string'
      ) {
        const updated = renamed.get(pdf.stringToPDFString(value, true));
        if (updated) {
          requirePdf(right.get(key) === updated, 'relationship');
          continue;
        }
      }
      compare(value, right.getRaw(key), depth + 1);
    }
  }
  return compare;
}

function copyCatalog(editor, primary, pdf) {
  const root = primary.xref.getCatalogObj();
  const info = primary.xref.trailer.get('Info');
  // PDF.js normally replaces the author's metadata with browser defaults.
  // Preserve the primary document's facts and reject complex, opaque entries.
  editor.glitchpadInfo = new Map();
  for (const [key, value] of info ?? []) {
    requirePdf(
      (typeof value === 'string' || value instanceof pdf.Name) &&
        !/^GTS_/i.test(key),
    );
    editor.infoDict.set(key, value);
    if (typeof value === 'string')
      editor.glitchpadInfo.set(key, pdf.stringToPDFString(value));
  }
  for (const key of ['Lang', 'PageMode', 'PageLayout']) {
    if (!root.has(key)) continue;
    const value = root.get(key);
    requirePdf(typeof value === 'string' || value instanceof pdf.Name);
    editor.rootDict.set(key, value);
  }
  if (root.has('Metadata')) {
    const meta = root.get('Metadata').clone();
    const ref = editor.newRef;
    editor.xref[ref.num] = meta;
    editor.rootDict.set('Metadata', ref);
  }
  if (root.has('ViewerPreferences')) {
    const preferences = new pdf.Dict();
    for (const [key, value] of root.get('ViewerPreferences')) {
      requirePdf(
        typeof value === 'boolean' ||
          value instanceof pdf.Name ||
          Number.isSafeInteger(value),
      );
      preferences.set(key, value);
    }
    editor.rootDict.set('ViewerPreferences', preferences);
  }
  const mark = root.get('MarkInfo');
  if (mark) {
    const dict = new pdf.Dict();
    for (const [key, value] of mark) {
      requirePdf(typeof value === 'boolean');
      dict.set(key, value);
    }
    editor.rootDict.set('MarkInfo', dict);
  }
}

function outline(doc, mapping) {
  let count = 0;
  const walk = (items, depth) => {
    requirePdf(depth <= 32, 'size');
    return (items ?? []).map((item) => {
      requirePdf(++count <= 4096, 'size');
      const dest =
        typeof item.dest === 'string'
          ? doc.catalog.destinations.get(item.dest)
          : item.dest;
      requirePdf(Array.isArray(dest) && mapping.has(dest[0]), 'relationship');
      return [
        item.title,
        mapping.get(dest[0]),
        dest.slice(1).map((v) => v?.name ?? v),
        walk(item.items, depth + 1),
      ];
    });
  };
  return walk(doc.catalog.documentOutlineForEditor, 0);
}

async function prepare(infos, pdf) {
  const ordered = [],
    labels = [],
    outlines = [],
    fields = new Set();
  let annotations = 0,
    hasLabels = false;
  for (const { document: doc, includePages, pageIndices } of infos) {
    const mapping = new Map();
    for (const [index, slot] of pageIndices.entries()) {
      const oldIndex = includePages?.[index] ?? index;
      const page = await doc.getPage(oldIndex);
      requirePdf(page.ref && !mapping.has(page.ref), 'relationship');
      mapping.set(page.ref, slot);
      ordered[slot] = { doc, page };
      hasLabels ||= !!doc.catalog.pageLabels;
      labels[slot] = doc.catalog.pageLabels?.[oldIndex] ?? String(slot + 1);
      requirePdf((annotations += page.annotations.length) <= 10000, 'size');
    }
    for (const dest of doc.catalog.destinations.values()) {
      requirePdf(mapping.has(dest[0]), 'relationship');
    }
    for (const field of doc.catalog.acroForm?.getArray('Fields') ?? []) {
      const name = field.get('T');
      requirePdf(
        typeof name === 'string' && !fields.has(pdf.stringToPDFString(name)),
        'relationship',
      );
      fields.add(pdf.stringToPDFString(name));
    }
    outlines.push(...outline(doc, mapping));
  }
  return { ordered, labels: hasLabels ? labels : null, outlines };
}

async function verify(
  editor,
  primary,
  output,
  { ordered, labels, outlines, figure },
  pdf,
) {
  requirePdf(
    output.numPages === ordered.length &&
      JSON.stringify(output.catalog.pageLabels) === JSON.stringify(labels),
  );
  const pages = [],
    mapping = new Map(),
    documents = new Map();
  for (const [slot, { doc, page }] of ordered.entries()) {
    const result = await output.getPage(slot);
    requirePdf(result.ref === editor.newPages[slot]);
    pages.push(result);
    mapping.set(result.ref, slot);
    if (!documents.has(doc))
      documents.set(doc, {
        refs: new Map(),
        slots: [],
        renamed: editor.oldPages[slot].documentData.dedupNamedDestinations,
      });
    const state = documents.get(doc);
    state.refs.set(page.ref, result.ref);
    state.slots.push(slot);
  }
  requirePdf(
    JSON.stringify(outline(output, mapping)) === JSON.stringify(outlines),
    'relationship',
  );
  for (const [doc, { refs, slots, renamed }] of documents) {
    const compare = compareObjects(doc, output, refs, renamed, pdf);
    if (doc === primary) {
      if (doc.xref.trailer.has('Info'))
        compare(doc.xref.trailer.get('Info'), output.xref.trailer.get('Info'));
      for (const key of [
        'Metadata',
        'Lang',
        'ViewerPreferences',
        'PageMode',
        'PageLayout',
        'MarkInfo',
      ]) {
        const root = doc.xref.getCatalogObj();
        if (root.has(key))
          compare(root.get(key), output.xref.getCatalogObj().get(key));
      }
    }
    for (const [name, dest] of doc.catalog.destinations)
      compare(dest, output.catalog.destinations.get(renamed.get(name) ?? name));
    for (const [name, attachment] of doc.catalog.rawEmbeddedFiles ?? [])
      compare(attachment, output.catalog.rawEmbeddedFiles?.get(name));
    // Comparing widget appearances alone misses changed defaults when two
    // forms reuse a resource name for different fonts. Check what a reader
    // would use to edit the retained fields as well.
    const form = doc.catalog.acroForm;
    if (
      form &&
      slots.some((slot) =>
        ordered[slot].page.annotations.some(
          (ref) => doc.xref.fetchIfRef(ref).get('Subtype')?.name === 'Widget',
        ),
      )
    ) {
      const saved = output.catalog.acroForm;
      requirePdf(saved, 'relationship');
      for (const key of ['DA', 'DR', 'Q', 'NeedAppearances']) {
        if (form.has(key) || saved.has(key))
          compare(form.get(key), saved.get(key));
      }
    }
    for (const slot of slots) {
      const before = ordered[slot].page,
        after = pages[slot];
      for (const key of [
        'mediaBox',
        'cropBox',
        'rotate',
        'userUnit',
        'content',
        'resources',
        'annotations',
      ])
        compare(before[key], after[key]);
      // PDF.js normalizes inherited boxes and clones other page-specific
      // properties. Verify both the effective geometry and the extra entries.
      for (const box of ['BleedBox', 'TrimBox', 'ArtBox']) {
        compare(
          before.getBoundingBox(box) ?? before.cropBox,
          after.getBoundingBox(box) ?? after.cropBox,
        );
      }
      for (const [key, value] of before.pageDict.getRawEntries()) {
        if (
          ![
            'Type',
            'Parent',
            'Resources',
            'Contents',
            'Annots',
            'StructParents',
            'UserUnit',
            'Rotate',
            'MediaBox',
            'CropBox',
            'BleedBox',
            'TrimBox',
            'ArtBox',
          ].includes(key)
        )
          compare(value, after.pageDict.getRaw(key));
      }
      if (before.pageDict.has('StructParents')) {
        const describe = async (page) => {
          const tree = await page.getStructTree();
          requirePdf(tree, 'relationship');
          if (page === before && slot === figure?.page) {
            const container =
              tree.children.length === 1 && tree.children[0].role === 'Document'
                ? tree.children[0]
                : tree;
            container.children.push({
              role: 'Figure',
              children: [{ type: 'annotation' }],
              alt: figure.text,
            });
          }
          return JSON.stringify(tree, (key, value) =>
            key === 'id' ? undefined : value,
          );
        };
        requirePdf(
          (await describe(before)) === (await describe(after)),
          'relationship',
        );
      }
    }
  }
}

export async function assemblePdf({ source, command, limit }, pdf) {
  const inputs = [source, ...(command.op === 'insert' ? command.imports : [])];
  requirePdf(
    inputs.every((bytes) => bytes instanceof Uint8Array && bytes.length) &&
      inputs.reduce((n, b) => n + b.length, 0) <= limit,
    'size',
  );
  pdf.budget = writerBudget(limit);
  pdf.setVerbosityLevel(0);
  try {
    const docs = [];
    let count = 0;
    for (const bytes of inputs) {
      const doc = await openPdf(bytes, docs.length, pdf);
      requirePdf((count += doc.numPages) <= maxPages, 'size');
      docs.push(doc);
    }
    if (command.op === 'inspect')
      return {
        bytes: source,
        sourceCount: count,
        pageCount: count,
        importedCounts: [],
        index: {
          ...(await inspectMarks(docs[0], pdf)),
          fields: inspectFields(docs[0], pdf),
        },
      };
    if (command.op === 'field') editField(docs[0], command, pdf, limit);
    const editing = command.op === 'mark';
    const attach = editing
      ? await editMark(docs[0], command, pdf, limit)
      : undefined;
    const infos = plan(
      docs,
      editing || command.op === 'field'
        ? { op: 'arrange', pages: Array.from({ length: count }, (_, i) => i) }
        : command,
    );
    const model = await prepare(infos, pdf);
    if (attach) model.figure = { page: command.page, text: command.value.text };
    const [primary, ...imports] = docs;
    const editor = new pdf.PDFEditor({ useObjectStreams: false });
    copyCatalog(editor, primary, pdf);
    // Freeze the displayed label per surviving identity. Upstream only copies
    // some single-document numbering rules and drops labels during insertion.
    const write = editor.writePDF.bind(editor);
    editor.writePDF = () => {
      attach?.(editor);
      if (editor.structTreeKids.length && !editor.rootDict.has('MarkInfo')) {
        const mark = new pdf.Dict();
        mark.set('Marked', true);
        editor.rootDict.set('MarkInfo', mark);
      }
      if (model.labels)
        editor.pageLabels = model.labels.map((label, i) => {
          const dict = new pdf.Dict();
          dict.set('P', pdf.stringToAsciiOrUTF16BE(label));
          return [i, dict];
        });
      return write();
    };
    const bytes = await editor.extractPages(infos, null, primary);
    pdf.budget.output(bytes.length);
    const output = await openPdf(bytes, 'result', pdf);
    await verify(editor, primary, output, model, pdf);
    await inspectMarks(output, pdf);
    return {
      bytes,
      pageCount: output.numPages,
      sourceCount: primary.numPages,
      importedCounts: imports.map((doc) => doc.numPages),
    };
  } finally {
    delete pdf.budget;
  }
}

export function installPdfWriter(scope, pdf) {
  scope.addEventListener('message', async function receive({ data }) {
    if (data?.type !== 'glitchpad-pdf-write') return;
    scope.removeEventListener('message', receive);
    const type = 'glitchpad-pdf-result';
    try {
      const result = await assemblePdf(data, pdf);
      scope.postMessage({ type, ...result }, [result.bytes.buffer]);
    } catch (error) {
      scope.postMessage({
        type,
        error:
          error instanceof Refusal
            ? error.message
            : error instanceof pdf.PasswordException
              ? 'protected'
              : 'failed',
      });
    }
  });
}
