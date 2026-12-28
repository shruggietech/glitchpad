import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pdfPackageRoot, preparePdfAssets } from './prepare-pdf-assets.mjs';
import { transformPdfWorker } from './lib/pdf-worker-compatibility.mjs';

test('reviewed worker pins static decoder and bounded inspection boundaries', async () => {
  const code = await readFile(
    join(pdfPackageRoot(), 'legacy/build/pdf.worker.mjs'),
    'utf8',
  );
  const transformed = transformPdfWorker(code);
  assert.ok(
    transformed.includes(
      "import __glitchpadJbig2 from 'pdfjs-dist/wasm/jbig2_nowasm_fallback.js'",
    ),
  );
  assert.ok(
    transformed.includes(
      "import __glitchpadOpenJpeg from 'pdfjs-dist/wasm/openjpeg_nowasm_fallback.js'",
    ),
  );
  for (const name of [
    'outline',
    'labels',
    'destination',
    'metadata',
    'annotations',
  ])
    assert.ok(transformed.includes('__glitchpadBoundPdfReply("' + name + '"'));
  assert.ok(transformed.includes('sink: __glitchpadBoundPdfTextSink(sink)'));
  assert.ok(!/\bimport\s*\(/.test(transformed));
  assert.throws(() => transformPdfWorker(code + '\n'), /unreviewed input/);
});

test('offline resources include CMaps and BSD symbol fonts only', async () => {
  const result = await preparePdfAssets();
  assert.equal(result.version, '6.5.438');
  assert.ok(result.resources > 100);
  const data = await readFile(
    new URL(
      '../apps/glitchpad/src/pdf-generated/resources.ts',
      import.meta.url,
    ),
    'utf8',
  );
  assert.ok(data.includes('FoxitSymbol.pfb'));
  assert.ok(data.includes('FoxitDingbats.pfb'));
  assert.ok(!/Liberation|\.ttf|quickjs/i.test(data));
});

// Execute the transformed upstream method so async module semantics are covered.
test('static decoder rewrite awaits the factory before instantiating both codecs', async () => {
  const code = await readFile(
    join(pdfPackageRoot(), 'legacy/build/pdf.worker.mjs'),
    'utf8',
  );
  const transformed = transformPdfWorker(code);
  const method = transformed.match(
    /async #getJsInstance\(imports\) \{([\s\S]*?)\n  \}/,
  );
  assert.ok(method, 'reviewed upstream decoder method must be present');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  for (const name of [
    'jbig2_nowasm_fallback.js',
    'openjpeg_nowasm_fallback.js',
  ]) {
    const imports = { codec: name };
    const exports = { decoded: name };
    let called = 0;
    const invoke = new AsyncFunction(
      '__glitchpadPdfDecoder',
      'imports',
      method[1],
    );
    const result = await invoke.call(
      { _noWasmFilename: name },
      (observed) => {
        assert.equal(observed, name);
        return (actualImports) => {
          called++;
          assert.equal(actualImports, imports);
          return exports;
        };
      },
      imports,
    );
    assert.equal(called, 1);
    assert.equal(result.exports, exports);
  }
});

test('failed image data emits an explicit bounded failure while valid pixels retain their transport', async () => {
  const code = await readFile(
    join(pdfPackageRoot(), 'legacy/build/pdf.worker.mjs'),
    'utf8',
  );
  const transformed = transformPdfWorker(code);
  const method = transformed.match(
    /_sendImgData\(objId, imgData, cacheGlobally = false\) \{([\s\S]*?)\n  \}/,
  );
  assert.ok(method);
  let failures = 0;
  const sent = [];
  const invoke = new Function(
    '__glitchpadPdfImageFailure',
    'objId',
    'imgData',
    'cacheGlobally',
    method[1],
  );
  const receiver = {
    parsingType3Font: false,
    pageProxyId: 7,
    handler: {
      send: (...args) => {
        sent.push(args);
        return 'sent';
      },
    },
  };
  const pixels = { data: new Uint8Array(4) };
  assert.equal(
    invoke.call(receiver, () => failures++, 'valid', pixels, false),
    'sent',
  );
  assert.equal(failures, 0);
  assert.equal(sent[0][1][3], pixels);
  assert.equal(
    invoke.call(receiver, () => failures++, 'failed', null, false),
    'sent',
  );
  assert.equal(failures, 1);
  assert.equal(sent[1][1][3], null);
  invoke.call(receiver, () => failures++, 'cached-failed', null, true);
  assert.equal(failures, 2);
});

test('attachment transport is explicit and bypasses unbounded attachment loading', async () => {
  const code = transformPdfWorker(
    await readFile(
      join(pdfPackageRoot(), 'legacy/build/pdf.worker.mjs'),
      'utf8',
    ),
  );
  assert.ok(code.includes('ensureCatalog("glitchpadAttachments")'));
  assert.ok(code.includes('ensureCatalog("glitchpadAttachments", [id])'));
  assert.ok(!code.includes('fileStream.getString()'));
});

// Exercise the real transformed parser and decoder against generated PDFs. The
// test isolates the worker from WebView-only font, image and transport imports.
test('catalog extracts only selected raw/Flate bytes and bounds hostile streams and trees', async (t) => {
  const { deflateSync } = await import('node:zlib');
  const { serializePdfObjects } = await import('./generate-pdf-fixtures.mjs');
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { pathToFileURL } = await import('node:url');
  const dir = await mkdtemp(join(tmpdir(), 'glitchpad-worker-'));
  const worker = join(dir, 'worker.mjs');
  const previous = globalThis.pdfjsWorker;
  t.after(async () => {
    globalThis.pdfjsWorker = previous;
    await rm(dir, { recursive: true });
  });
  const code = transformPdfWorker(
    await readFile(
      join(pdfPackageRoot(), 'legacy/build/pdf.worker.mjs'),
      'utf8',
    ),
  );
  const runtime = new URL('./lib/pdf-attachment-catalog.mjs', import.meta.url)
    .href;
  await writeFile(
    worker,
    'import {pdfAttachmentCatalog as __glitchpadPdfAttachments} from ' +
      JSON.stringify(runtime) +
      ';\n' +
      code.slice(code.indexOf('/**\n * @licstart')) +
      '\nexport {LocalPdfManager};\n',
  );
  const { LocalPdfManager } = await import(pathToFileURL(worker).href);

  const contents = Uint8Array.of(0, 1, 2, 199, 250, 255);
  const sample = async (
    data,
    filter = '/Filter /FlateDecode',
    tree = '/Names [(a) 5 0 R (b) 7 0 R]',
  ) => {
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 4 0 R >> /AF [5 0 R] >>',
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>',
      '<< ' + tree + ' >>',
      '<< /Type /Filespec /F (test.bin) /Desc (Raw) /EF << /F 6 0 R >> >>',
      '<< /Length 3 >>\nstream\nabc\nendstream',
      '<< /Type /Filespec /F (test.bin) /Desc (Selected) /EF << /F 8 0 R >> >>',
      '<< /Type /EmbeddedFile /Subtype /application#2Foctet-stream /Length ' +
        data.length +
        ' ' +
        filter +
        ' >>\nstream\n' +
        data.toString('latin1') +
        '\nendstream',
    ];
    objects.push('<< /Title (S059 attachments) >>');
    const manager = new LocalPdfManager({
      source: Uint8Array.from(serializePdfObjects(objects, 1, 9)),
      evaluatorOptions: {},
    });
    await manager.initDocument(false);
    return manager;
  };
  const load = (manager, id) =>
    manager.ensureCatalog('glitchpadAttachments', [id]);
  const compressed = deflateSync(contents);
  const doc = await sample(compressed);
  assert.equal(await doc.ensureCatalog('attachments'), null);
  const list = await load(doc);
  assert.equal(list.size, 2);
  assert.equal(list.get('file-0').size, 3);
  assert.equal(list.get('file-1').type, 'application/octet-stream');
  assert.equal(list.get('file-1').status, 'available');
  assert.equal(list.get('file-1').description, 'Selected');
  assert.equal(list.get('file-1').content, undefined);
  assert.deepEqual(
    await load(doc, 'file-0'),
    Uint8Array.from(Buffer.from('abc')),
  );
  const singleton = await sample(compressed, '/Filter [/FlateDecode]');
  assert.deepEqual(await load(singleton, 'file-1'), contents);
  const selected = await load(doc, 'file-1');
  assert.deepEqual(selected, contents);
  assert.equal(selected.buffer.byteLength, contents.length);
  assert.equal(await load(doc, 'file-2'), null);
  for (const [mode, status] of [
    ['/Filter /Crypt', 'encrypted'],
    ['/Filter /LZWDecode', 'unsupported'],
    ['/Filter /FlateDecode /Params << /Size 20000000 >>', 'limited'],
    ['/Filter /FlateDecode /Params << /Size -1 >>', 'malformed'],
  ]) {
    const denied = await sample(compressed, mode);
    assert.equal((await load(denied)).get('file-1').status, status);
    if (status === 'malformed') await assert.rejects(load(denied, 'file-1'));
    else assert.equal(await load(denied, 'file-1'), null);
  }
  // Content bytes are not read by listing. Truncation, trailer corruption and
  // an incorrect /Size must each fail when the user selects that record.
  const truncated = await sample(compressed.subarray(0, 5));
  assert.equal((await load(truncated)).get('file-1').status, 'available');
  await assert.rejects(load(truncated, 'file-1'));
  const wrong = await sample(
    compressed,
    '/Filter /FlateDecode /Params << /Size 1 >>',
  );
  await assert.rejects(load(wrong, 'file-1'));
  assert.deepEqual(
    await load(await sample(deflateSync(Buffer.alloc(0))), 'file-1'),
    new Uint8Array(0),
  );
  const corrupt = Buffer.from(compressed);
  corrupt[corrupt.length - 1] ^= 1;
  await assert.rejects(load(await sample(corrupt), 'file-1'));
  const bomb = await sample(deflateSync(Buffer.alloc(16 * 1024 * 1024 + 1)));
  assert.equal((await load(bomb)).get('file-1').status, 'available');
  await assert.rejects(load(bomb, 'file-1'), /expansion limit/);
  for (const tree of [
    '/Kids [4 0 R]',
    '/Names [' + '(k) 5 0 R '.repeat(129) + ']',
    '/Kids [' + '5 0 R '.repeat(256) + ']',
  ])
    await assert.rejects(load(await sample(compressed, '', tree)));
});
