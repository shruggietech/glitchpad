import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const reviewedWorkerSha256 =
  '8336aabf764cb08c818555a2fd2545e4fed10837146de927564875c93b3c4f83';
const upstreamImport = '`${WasmImage.#wasmUrl}${this._noWasmFilename}`';
const importBlock =
  'await import(\n    /*webpackIgnore: true*/\n    /*@vite-ignore*/\n    ' +
  upstreamImport +
  ')';

export function transformPdfWorker(code) {
  if (createHash('sha256').update(code).digest('hex') !== reviewedWorkerSha256)
    throw new Error('PDF worker transform refused unreviewed input');
  const edit = (before, after) => {
    const at = code.indexOf(before);
    if (at < 0 || code.indexOf(before, at + 1) >= 0)
      throw new Error('PDF worker boundary anchor mismatch');
    code = code.slice(0, at) + after + code.slice(at + before.length);
  };
  edit(
    'return pdfManager.ensureCatalog("documentOutline");',
    'return pdfManager.ensureCatalog("documentOutline").then(value => __glitchpadBoundPdfReply("outline", value));',
  );
  edit(
    'return pdfManager.ensureCatalog("pageLabels");',
    'return pdfManager.ensureCatalog("pageLabels").then(value => __glitchpadBoundPdfReply("labels", value));',
  );
  edit(
    'return pdfManager.ensureCatalog("getDestination", [id]);',
    'return pdfManager.ensureCatalog("getDestination", [id]).then(value => __glitchpadBoundPdfReply("destination", value));',
  );
  edit(
    'return Promise.all([pdfManager.ensureDoc("documentInfo"), pdfManager.ensureCatalog("metadata"), pdfManager.ensureCatalog("hasStructTree")]);',
    'return Promise.all([pdfManager.ensureDoc("documentInfo"), pdfManager.ensureCatalog("metadata"), pdfManager.ensureCatalog("hasStructTree")]).then(value => __glitchpadBoundPdfReply("metadata", value));',
  );
  edit(
    'return await page.getAnnotationsData(handler, task, intent);',
    'return __glitchpadBoundPdfReply("annotations", await page.getAnnotationsData(handler, task, intent));',
  );
  edit(
    '        page.extractTextContent({\n          handler,\n          task,\n          sink,',
    '        page.extractTextContent({\n          handler,\n          task,\n          sink: __glitchpadBoundPdfTextSink(sink),',
  );
  edit(
    '  _sendImgData(objId, imgData, cacheGlobally = false) {',
    '  _sendImgData(objId, imgData, cacheGlobally = false) {\n    if (imgData === null) __glitchpadPdfImageFailure();',
  );
  // The stock attachment getter is also reached by outline and annotation
  // inspection. Only explicit directory and export requests may access files.
  const from = code.indexOf('  get attachments() {');
  const to = code.indexOf('  get rawEmbeddedFiles() {', from);
  if (from < 0 || to <= from) throw new Error('PDF catalog boundary mismatch');
  edit(
    code.slice(from, to),
    [
      '  get attachments() { return null; }',
      '  glitchpadAttachments(id) {',
      '    return __glitchpadPdfAttachments(this.#catDict,this.xref,id,{Dict,Ref,Lexer,Stream,Parser,FileSpec,isCmd,isName,stringToPDFString,FlateStream,MissingDataException});',
      '  }',
      '',
    ].join('\n'),
  );
  edit(
    'return pdfManager.ensureCatalog("attachments");',
    'return pdfManager.ensureCatalog("glitchpadAttachments");',
  );
  edit(
    'return await pdfManager.ensureCatalog("attachmentContent", [id]);',
    'return await pdfManager.ensureCatalog("glitchpadAttachments", [id]);',
  );
  // Tagged-document supplements must not inflate arbitrary file streams just
  // because a structure element advertises a MathML alternative.
  const math = code.indexOf('    let AFs = this.dict.get("AF") || [];');
  const attributes = code.indexOf(
    '    for (const attributes of this.attributes) {',
    math,
  );
  if (math < 0 || attributes <= math)
    throw new Error('PDF supplement boundary mismatch');
  edit(code.slice(math, attributes), '');
  edit(
    'this.#readBlock();\n    } catch (ex) {',
    'this.#readBlock();\n    } catch (ex) {\n      if (this.glitchpadStrict) throw ex;',
  );
  // The page writer uses a separate instance of this same isolated worker.
  // Leave reader allocations untouched when there is no active writer.
  edit(
    'const buffer2 = new Uint8Array(size);',
    '__glitchpadWriter.budget?.decode(size); const buffer2 = new Uint8Array(size);',
  );
  edit(
    'const array = new Uint8Array(totalLength);',
    '__glitchpadWriter.budget?.output(totalLength); const array = new Uint8Array(totalLength);',
  );
  edit(
    'await writeObject(ref, data, buffer, xref);',
    'await writeObject(ref, data, buffer, xref); __glitchpadWriter.budget?.append(buffer);',
  );
  edit(
    'const infoMap = this.#makeInfo();',
    'const infoMap = this.glitchpadInfo ?? this.#makeInfo();',
  );
  edit(
    'if (!isFilterZeroCompressedObject && !cryptFilterName',
    'if (!__glitchpadWriter.budget && !isFilterZeroCompressedObject && !cryptFilterName',
  );
  edit(
    'newDestinations.set(key, dest);',
    'newDestinations.set(key, dest); if (__glitchpadWriter.budget) documentData.usedNamedDestinations.add(key);',
  );
  const writer = fileURLToPath(
    new URL('./pdf-writer.mjs', import.meta.url),
  ).replaceAll('\\', '/');
  const offset = code.indexOf(importBlock);
  if (offset < 0 || code.indexOf(importBlock, offset + 1) >= 0)
    throw new Error('PDF static decoder transform occurrence mismatch');
  const replacement =
    'await Promise.resolve({ default: __glitchpadPdfDecoder(this._noWasmFilename) })';
  const bounds = fileURLToPath(
    new URL(
      '../../apps/glitchpad/src/domain/pdf-worker-bounds.ts',
      import.meta.url,
    ),
  ).replaceAll('\\', '/');
  return [
    '/*! Glitchpad modifies the Mozilla PDF.js worker to constrain file inspection, decoding and execution. */',
    'import {installPdfWriter as __glitchpadInstallWriter} from ' +
      JSON.stringify(writer) +
      ';',
    'import {pdfAttachmentCatalog as __glitchpadPdfAttachments} from ' +
      JSON.stringify(
        fileURLToPath(
          new URL('./pdf-attachment-catalog.mjs', import.meta.url),
        ).replaceAll('\\', '/'),
      ) +
      ';',
    "function __glitchpadPdfImageFailure() { self.postMessage({ type: 'glitchpad-pdf-decode-failure' }); }",
    'import {boundPdfReply as __glitchpadBoundPdfReply,boundPdfTextSink as __glitchpadBoundPdfTextSink} from ' +
      JSON.stringify(bounds) +
      ';',
    "import __glitchpadJbig2 from 'pdfjs-dist/wasm/jbig2_nowasm_fallback.js';",
    "import __glitchpadOpenJpeg from 'pdfjs-dist/wasm/openjpeg_nowasm_fallback.js';",
    "function __glitchpadPdfDecoder(name) { if (name === 'jbig2_nowasm_fallback.js') return __glitchpadJbig2; if (name === 'openjpeg_nowasm_fallback.js') return __glitchpadOpenJpeg; throw new Error('Unknown PDF decoder'); }",
    code.slice(0, offset) +
      replacement +
      code.slice(offset + importBlock.length),
    'const __glitchpadWriter = {LocalPdfManager,PDFEditor,Dict,Name,Ref,Stream,BaseStream,PasswordException,stringToAsciiOrUTF16BE,stringToPDFString,setVerbosityLevel};',
    "if (typeof self !== 'undefined' && typeof __glitchpadInstallWriter === 'function') __glitchpadInstallWriter(self,__glitchpadWriter);",
  ].join('\n');
}

export function pdfWorkerCompatibility() {
  return {
    name: 'glitchpad-reviewed-pdf-worker',
    enforce: 'pre',
    transform(code, id) {
      if (
        !id
          .replaceAll('\\', '/')
          .endsWith('/pdfjs-dist/legacy/build/pdf.worker.mjs')
      )
        return null;
      return { code: transformPdfWorker(code), map: null };
    },
  };
}
