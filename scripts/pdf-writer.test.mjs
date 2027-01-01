import { signable } from './lib/pdf-signing-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  serializePdfObjects,
  createPdfFixture,
} from './generate-pdf-fixtures.mjs';
import { pdfPackageRoot } from './prepare-pdf-assets.mjs';
import { transformPdfWorker } from './lib/pdf-worker-compatibility.mjs';
import { assemblePdf } from './lib/pdf-writer.mjs';

const pdf = await import(
  pathToFileURL(join(pdfPackageRoot(), 'legacy/build/pdf.mjs')).href
);
await import(
  pathToFileURL(join(pdfPackageRoot(), 'legacy/build/pdf.worker.mjs')).href
);
const run = promisify(execFile);
function stream(data, keys = '') {
  return (
    '<< ' +
    keys +
    ' /Length ' +
    data.length +
    ' >>\nstream\n' +
    data +
    '\nendstream'
  );
}
function fixture(id, extra = '', defaultFont = 'Helvetica') {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /PageLabels << /Nums [0 << /S /D /P (' +
      id +
      ') >>] >> /AcroForm << /Fields [10 0 R] /DA (/F1 10 Tf 0 g) /DR << /Font << /F1 22 0 R >> >> >> /Outlines 16 0 R /MarkInfo << /Marked true >> /StructTreeRoot 18 0 R /Lang (en) ' +
      extra +
      ' >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /Resources << /Font << /F1 8 0 R >> /XObject << /I 7 0 R >> >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 5 0 R /Annots [9 0 R 10 0 R 11 0 R 12 0 R 13 0 R 14 0 R 23 0 R] /TrimBox [10 10 290 380] /StructParents 0 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Rotate 90 /Contents 6 0 R >>',
    stream(
      'BT /F1 10 Tf 25 50 Td (' +
        id +
        '1) Tj ET /Figure << /MCID 0 >> BDC q 16 0 0 16 4 4 cm /I Do Q EMC',
    ),
    stream('BT /F1 10 Tf 25 50 Td (' + id + '2) Tj ET'),
    stream(
      'abc',
      '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8',
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont ' +
      (id === 'A' ? '/Helvetica' : '/Courier') +
      ' >>',
    '<< /Type /Annot /Subtype /Link /Dest [4 0 R /Fit] /P 3 0 R /Rect [30 30 80 40] >>',
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (field' +
      id +
      ') /P 3 0 R /V (Updated) /Rect [10 150 80 170] /AP << /N 15 0 R >> >>',
    '<< /Type /Annot /Subtype /Ink /P 3 0 R /NM (ink' +
      id +
      ') /InkList [[10 100 20 118 40 110]] /Rect [10 100 50 120] >>',
    '<< /Type /Annot /Subtype /Highlight /P 3 0 R /NM (highlight' +
      id +
      ') /Rect [20 50 60 60] /QuadPoints [20 60 60 60 20 50 60 50] >>',
    '<< /Type /Annot /Subtype /Text /P 3 0 R /NM (note' +
      id +
      ') /Contents (Remember) /Rect [10 70 20 80] >>',
    '<< /Type /Annot /Subtype /Stamp /P 3 0 R /NM (signature' +
      id +
      ') /Contents (Visible signature) /Rect [20 200 90 220] /AP << /N 21 0 R >> >>',
    stream(
      'BT /F1 10 Tf 2 5 Td (Updated) Tj ET',
      '/Type /XObject /Subtype /Form /BBox [0 0 70 20] /Resources << /Font << /F1 22 0 R >> >>',
    ),
    '<< /Type /Outlines /First 17 0 R /Last 17 0 R /Count 1 >>',
    '<< /Title (Chapter ' + id + ') /Parent 16 0 R /Dest [4 0 R /Fit] >>',
    '<< /Type /StructTreeRoot /K [19 0 R] /ParentTree << /Nums [0 [19 0 R]] >> /ParentTreeNextKey 1 >>',
    '<< /Type /StructElem /S /Figure /Alt (Icon ' +
      id +
      ') /P 18 0 R /Pg 3 0 R /K 0 >>',
    '<< /Title (Primary ' +
      id +
      ') /Creator (Authoring tool) /Author (Writer) /Subject (Subject) >>',
    stream(
      '1 w 1 10 m 9 12 l 12 1 l 35 15 l S',
      '/Type /XObject /Subtype /Form /BBox [0 0 70 20] /Resources << >>',
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont /' + defaultFont + ' >>',
    '<< /Type /Annot /Subtype /FreeText /P 3 0 R /NM (text' +
      id +
      ') /Contents (Editable) /DA (/F1 10 Tf 0 g) /Rect [20 260 90 280] /AP << /N 24 0 R >> >>',
    stream(
      'BT /F1 10 Tf 2 5 Td (Editable) Tj ET',
      '/Type /XObject /Subtype /Form /BBox [0 0 70 20] /Resources << /Font << /F1 22 0 R >> >>',
    ),
  ];
  if (extra.includes('/EmbeddedFiles'))
    objects.push(
      '<< /Type /Filespec /F (readme.txt) /EF << /F 26 0 R >> >>',
      stream('S063 exact attachment', '/Type /EmbeddedFile'),
    );
  return new Uint8Array(serializePdfObjects(objects, 1, 20));
}
async function worker(t) {
  const dir = await mkdtemp(join(tmpdir(), 'glitchpad-writer-'));
  const path = join(dir, 'worker.mjs');
  const previous = globalThis.pdfjsWorker;
  t.after(async () => {
    globalThis.pdfjsWorker = previous;
    await rm(dir, { recursive: true });
  });
  const source = transformPdfWorker(
    await readFile(
      join(pdfPackageRoot(), 'legacy/build/pdf.worker.mjs'),
      'utf8',
    ),
  );
  await writeFile(
    path,
    source.slice(source.indexOf('/**\n * @licstart')) +
      '\nexport {__glitchpadWriter};\n',
  );
  const { __glitchpadWriter } = await import(pathToFileURL(path).href);
  globalThis.pdfjsWorker = previous;
  const write = (source, command, limit = 16 * 1024 * 1024) =>
    assemblePdf({ source, command, limit }, __glitchpadWriter);
  return { write, dir };
}
async function check(bytes, dir, order) {
  const task = pdf.getDocument({
    data: bytes.slice(),
    enableXfa: false,
    useWorkerFetch: false,
    useWasm: false,
    stopAtErrors: true,
  });
  try {
    const doc = await task.promise;
    assert.equal((await doc.getMetadata()).info.Title, 'Primary A');
    assert.deepEqual(await doc.getPageLabels(), order);
    for (const [index, id] of order.entries()) {
      const page = await doc.getPage(index + 1);
      assert.equal((await page.getTextContent()).items[0].str, id);
      assert.equal(page.rotate, id.endsWith('2') ? 90 : 0);
      if (!id.endsWith('1')) continue;
      const annots = await page.getAnnotations();
      assert.deepEqual(
        annots.map((a) => a.subtype),
        ['Link', 'Ink', 'Highlight', 'Text', 'Stamp', 'FreeText', 'Widget'],
      );
      assert.equal(
        await doc.getPageIndex(annots[0].dest[0]),
        order.indexOf(id[0] + '2'),
      );
      assert.equal(annots[5].contentsObj.str, 'Editable');
      assert.equal(annots[6].fieldValue, 'Updated');
      assert.equal(annots[6].hasAppearance, true);
      assert.equal(annots[1].inkLists.length, 1);
      assert.ok(annots[2].quadPoints);
      assert.equal(annots[3].contentsObj.str, 'Remember');
      assert.equal(annots[4].hasAppearance, true);
      assert.equal(
        (await page.getStructTree()).children[0].alt,
        'Icon ' + id[0],
      );
    }
  } finally {
    await task.destroy();
  }
  const path = join(dir, 'staged.pdf');
  await writeFile(path, bytes);
  await run('qpdf', ['--check', path], { windowsHide: true });
  const { stdout } = await run(
    'qpdf',
    ['--json', '--json-stream-data=inline', path],
    { windowsHide: true },
  );
  const { pages, qpdf, acroform } = JSON.parse(stdout);
  const obj = (ref) => qpdf[1]['obj:' + ref];
  const content = (ref) =>
    Buffer.from(obj(ref).stream.data, 'base64').toString('ascii');
  assert.equal(pages.length, order.length);
  for (const [index, page] of pages.entries()) {
    const id = order[index];
    assert.ok(content(page.contents[0]).includes('(' + id + ') Tj'));
    if (id.endsWith('2')) {
      assert.equal(page.outlines[0].title, 'Chapter ' + id[0]);
      continue;
    }
    assert.equal(content(page.images[0].object), 'abc');
    const a = obj(page.object).value['/Annots'].map((ref) => obj(ref).value);
    assert.ok(a.every((x) => x['/P'] === page.object));
    assert.equal(a[0]['/Dest'][0], pages[order.indexOf(id[0] + '2')].object);
    assert.equal(
      acroform.fields.find((f) => f.fullname === 'field' + id[0]).value,
      'u:Updated',
    );
    assert.ok(content(a[1]['/AP']['/N']).includes('(Updated)'));
    assert.deepEqual(a[2]['/InkList'], [[10, 100, 20, 118, 40, 110]]);
    assert.equal(a[3]['/QuadPoints'].length, 8);
    assert.equal(a[4]['/Contents'], 'u:Remember');
    assert.equal(a[6]['/Contents'], 'u:Editable');
    assert.ok(content(a[6]['/AP']['/N']).includes('(Editable)'));
    assert.deepEqual(obj(page.object).value['/TrimBox'], [10, 10, 290, 380]);
    assert.ok(content(a[5]['/AP']['/N']).includes('35 15 l S'));
    assert.ok(
      Object.values(qpdf[1]).some(
        (o) =>
          o.value?.['/Alt'] === 'u:Icon ' + id[0] &&
          o.value?.['/Pg'] === page.object,
      ),
    );
  }
}
test('production page writer keeps editable objects, relationships and mixed page order in PDF.js and qpdf', async (t) => {
  const { dir, write } = await worker(t);
  const a = fixture('A'),
    b = fixture('B');
  const inserted = await write(a, { op: 'insert', before: 1, imports: [b] });
  assert.deepEqual(inserted.importedCounts, [2]);
  assert.equal(inserted.sourceCount, 2);
  await check(inserted.bytes, dir, ['A1', 'B1', 'B2', 'A2']);
  const moved = await write(inserted.bytes, {
    op: 'arrange',
    pages: [3, 2, 0, 1],
  });
  await check(moved.bytes, dir, ['A2', 'B2', 'A1', 'B1']);
  const subset = await write(a, { op: 'export', pages: [1] });
  await check(subset.bytes, dir, ['A2']);
  assert.deepEqual(a, fixture('A'));
});
test('writer remaps duplicate named destinations across multiple inputs and accepts absent document information', async (t) => {
  const { write } = await worker(t);
  const doc = new Uint8Array(createPdfFixture({ hostile: false, padding: 0 }));
  const source = Uint8Array.from(
    Buffer.from(
      serializePdfObjects(
        [
          '<< /Type /Catalog /Pages 2 0 R >>',
          '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 50] >>',
        ],
        1,
        2,
      )
        .toString('ascii')
        .replace('/Info 2 0 R', '           '),
      'ascii',
    ),
  );
  const { bytes, importedCounts } = await write(source, {
    op: 'insert',
    before: 0,
    imports: [doc, doc],
  });
  assert.deepEqual(importedCounts, [4, 4]);
  const task = pdf.getDocument({
    data: bytes,
    useWorkerFetch: false,
    useWasm: false,
  });
  try {
    const reopened = await task.promise;
    assert.equal(reopened.numPages, 9);
    for (const [from, target] of [
      [1, 1],
      [5, 5],
    ]) {
      const [link] = await (await reopened.getPage(from)).getAnnotations();
      const dest = await reopened.getDestination(link.dest);
      assert.equal(await reopened.getPageIndex(dest[0]), target);
    }
  } finally {
    await task.destroy();
  }
});
test('writer preserves primary XML metadata, refuses conformance claims and bounded output overflow', async (t) => {
  const { write } = await worker(t);
  const xml = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><a>Title</a></x:xmpmeta>';
  const data = (value) =>
    Uint8Array.from(
      serializePdfObjects(
        [
          '<< /Type /Catalog /Pages 2 0 R /Metadata 4 0 R /ViewerPreferences << /DisplayDocTitle true >> >>',
          '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 20 30] >>',
          stream(value, '/Type /Metadata /Subtype /XML'),
          '<< /Title (Example) >>',
        ],
        1,
        5,
      ),
    );
  const input = data(xml),
    command = { op: 'export', pages: [0] };
  const { bytes } = await write(input, command);
  assert.ok(Buffer.from(bytes).includes(xml));
  await assert.rejects(write(data('<pdfaid:part>1</pdfaid:part>'), command));
  await assert.rejects(write(input, command, input.length), /size/);
});
test('writer refuses signed, encrypted, lossy, malformed and invalid selections', async (t) => {
  const { write } = await worker(t);
  const a = fixture('A'),
    arrange = { op: 'arrange', pages: [1, 0] };
  for (const pages of [[], [0], [2], [0, 0], [-1], [0.5]])
    await assert.rejects(write(a, { op: 'arrange', pages }));
  for (const input of [
    fixture('A', '/Perms << >>'),
    fixture('A', '/OpenAction [3 0 R /Fit]'),
    new Uint8Array(0),
    new Uint8Array([0, 1, 2]),
    new Uint8Array(createPdfFixture({ unsupportedEncryption: true })),
  ])
    await assert.rejects(write(input, arrange));
  for (const imports of [
    [a],
    [],
    [new Uint8Array([1])],
    [fixture('B', '', 'Courier')],
  ])
    await assert.rejects(write(a, { op: 'insert', before: 0, imports }));
  // A form dictionary cannot silently lose a field not connected to a page.
  const brokenForm = new Uint8Array(
    Buffer.from(
      Buffer.from(a)
        .toString('latin1')
        .replace('/Fields [10 0 R]', '/Fields [      ]'),
      'latin1',
    ),
  );
  await assert.rejects(write(brokenForm, arrange), /relationship/);
  const sample = async (name) =>
    Uint8Array.from(
      await readFile(
        new URL('../fixtures/pdf/' + name + '.pdf', import.meta.url),
      ),
    );
  for (const name of [
    's049-encrypted',
    's049-page-limit',
    's049-malformed',
    's050-cyclic-pages',
  ])
    await assert.rejects(write(await sample(name), arrange));
  const ceiling = await sample('s050-valid-10000');
  const last = await write(ceiling, { op: 'export', pages: [9999] });
  assert.equal(last.pageCount, 1);
  await assert.rejects(
    write(ceiling, { op: 'insert', before: 0, imports: [a] }),
    /size/,
  );
  const named = await write(
    new Uint8Array(createPdfFixture({ hostile: false, padding: 0 })),
    { op: 'arrange', pages: [1, 0, 3, 2] },
  );
  assert.equal(named.pageCount, 4);
});

const mark = {
  id: 'gp-abc',
  kind: 'note',
  rect: [20, 50, 70, 96],
  text: 'Résumé שלום',
  color: '#ad352e',
  size: 3,
  opacity: 0.85,
  points: [],
  alt: 'unset',
};
test('editing preserves inert attachment bytes and searchable text', async (t) => {
  const { write, dir } = await worker(t);
  const input = fixture(
    'A',
    '/Names << /EmbeddedFiles << /Names [(readme.txt) 25 0 R] >> >>',
  );
  const { bytes } = await write(input, { op: 'mark', page: 0, value: mark });
  const path = join(dir, 'retained.pdf');
  await writeFile(path, bytes);
  const result = await run('qpdf', ['--show-attachment=readme.txt', path], {
    windowsHide: true,
  });
  assert.equal(result.stdout, 'S063 exact attachment');
  const text = await run('pdftotext', [path, '-'], { windowsHide: true });
  assert.match(text.stdout, /A1/);
});
const pixels = {
  width: 2,
  height: 1,
  rgba: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 128]),
};
test('author, inspect, update and delete marks without losing searchable text', async (t) => {
  const { write, dir } = await worker(t);
  let bytes = fixture('A');
  const marks = [
    mark,
    { ...mark, kind: 'ink', points: [21, 52, 64, 93] },
    { ...mark, kind: 'highlight', points: [20, 96, 70, 96, 20, 50, 70, 50] },
    { ...mark, kind: 'marker', points: [24, 56, 66, 90] },
    { ...mark, kind: 'text' },
  ];
  for (const [i, item] of marks.entries()) {
    const value = { ...item, id: 'gp-test' + i };
    const cmd = {
      op: 'mark',
      page: 0,
      value,
      ...(item.kind === 'text' ? { pixels } : {}),
    };
    bytes = (await write(bytes, cmd)).bytes;
    await assert.rejects(write(bytes, cmd));
  }
  const inspect = async () => (await write(bytes, { op: 'inspect' })).index;
  assert.equal((await inspect()).marks.length, 5);
  bytes = (await write(bytes, { op: 'arrange', pages: [1, 0] })).bytes;
  const current = (await inspect()).marks[0];
  assert.equal(current.page, 1);
  assert.equal(current.text, mark.text);
  bytes = (
    await write(bytes, {
      op: 'mark',
      page: 1,
      target: current.id,
      value: { ...current, text: 'Updated' },
    })
  ).bytes;
  assert.equal((await inspect()).marks[0].text, 'Updated');
  for (const { id } of (await inspect()).marks)
    bytes = (await write(bytes, { op: 'mark', page: 1, target: id })).bytes;
  await check(bytes, dir, ['A2', 'A1']);
  await assert.rejects(
    write(bytes, { op: 'mark', page: 1, value: { ...mark, text: ' ' } }),
  );
  await assert.rejects(
    write(bytes, {
      op: 'mark',
      page: 1,
      value: { ...mark, rect: [0, 0, Infinity, 4] },
    }),
  );
});
test('described image parent tree and pixels survive merge, export and alt changes', async (t) => {
  const { write, dir } = await worker(t);
  const image = { ...mark, kind: 'image', alt: 'described' };
  let bytes = (
    await write(fixture('A'), { op: 'mark', page: 0, value: image, pixels })
  ).bytes;
  const inspect = async () =>
    (await write(bytes, { op: 'inspect' })).index.marks;
  bytes = (
    await write(bytes, {
      op: 'insert',
      before: 0,
      imports: [
        new Uint8Array(
          serializePdfObjects(
            [
              '<< /Type /Catalog /Pages 2 0 R >>',
              '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
              '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 90 100] >>',
              '<< /Title (Insert) >>',
            ],
            1,
            4,
          ),
        ),
      ],
    })
  ).bytes;
  bytes = (await write(bytes, { op: 'export', pages: [2, 1] })).bytes;
  assert.equal((await inspect())[0].page, 1);
  const file = join(dir, 'described.pdf');
  await writeFile(file, bytes);
  await run('qpdf', ['--check', file], { windowsHide: true });
  const inspectOutput = async () =>
    (
      await run('qpdf', ['--json', '--json-stream-data=inline', file], {
        windowsHide: true,
      })
    ).stdout;
  const dump = await inspectOutput();
  assert.ok(dump.includes(mark.text));
  assert.match(dump, /\/OBJR/);
  for (const alt of ['described', 'decorative', 'unset', 'described']) {
    const text = alt === 'described' ? '東京' : '';
    bytes = (
      await write(bytes, {
        op: 'mark',
        page: 1,
        target: image.id,
        value: { ...image, alt, text },
      })
    ).bytes;
    assert.equal((await inspect())[0].alt, alt);
    await writeFile(file, bytes);
    const json = await inspectOutput();
    const { pages, qpdf } = JSON.parse(json);
    const object = (ref) => qpdf[1]['obj:' + ref];
    const stamp = object(pages[1].object)
      .value['/Annots'].map((ref) => object(ref).value)
      .find((dict) => dict['/NM'] === 'u:' + image.id);
    assert.deepEqual(stamp['/Rect'], image.rect);
    const appearance = object(stamp['/AP']['/N']).stream;
    assert.equal(
      Buffer.from(appearance.data, 'base64')
        .toString()
        .includes('/Artifact BMC'),
      alt === 'decorative',
    );
    const raster = object(
      appearance.dict['/Resources']['/XObject']['/Im'],
    ).stream;
    assert.equal(raster.dict['/Width'], 2);
    assert.equal(raster.dict['/Height'], 1);
    assert.deepEqual(
      [...Buffer.from(raster.data, 'base64')],
      [255, 0, 0, 0, 0, 255],
    );
    assert.deepEqual(
      [...Buffer.from(object(raster.dict['/SMask']).stream.data, 'base64')],
      [255, 128],
    );
    assert.equal(json.includes('/OBJR'), alt === 'described');
    assert.ok(!json.includes(mark.text));
  }
  bytes = (await write(bytes, { op: 'mark', page: 1, target: image.id })).bytes;
  assert.deepEqual(await inspect(), []);
  await assert.rejects(
    write(bytes, {
      op: 'mark',
      page: 0,
      value: image,
      pixels: { ...pixels, width: 99999999 },
    }),
  );
});

test('untagged documents gain a document root and independent editable figures', async (t) => {
  const { write, dir } = await worker(t);
  let bytes = new Uint8Array(createPdfFixture({ hostile: false, padding: 0 }));
  for (const page of [0, 1]) {
    bytes = (
      await write(bytes, {
        op: 'mark',
        page,
        value: {
          ...mark,
          kind: 'image',
          alt: 'described',
          text: 'Figure ' + page,
        },
        pixels,
      })
    ).bytes;
  }
  bytes = (await write(bytes, { op: 'arrange', pages: [1, 0, 2, 3] })).bytes;
  const file = join(dir, 'roots.pdf');
  await writeFile(file, bytes);
  const { stdout } = await run('qpdf', ['--json', file], { windowsHide: true });
  assert.ok(stdout.includes('/Document'));
  const { index } = await write(bytes, { op: 'inspect' });
  assert.deepEqual(
    index.marks.map((m) => m.text),
    ['Figure 1', 'Figure 0'],
  );
  bytes = (await write(bytes, { op: 'mark', page: 1, target: mark.id })).bytes;
  await writeFile(file, bytes);
  const final = (await run('qpdf', ['--json', file], { windowsHide: true }))
    .stdout;
  assert.ok(final.includes('Figure 1') && !final.includes('Figure 0'));
});

test('bounded document notes reject excess text and path budgets before commit', async (t) => {
  const { write } = await worker(t);
  const bytes = fixture('A');
  const note = { ...mark, text: 'א'.repeat(16384) };
  const saved = await write(bytes, { op: 'mark', page: 0, value: note });
  assert.equal(
    (await write(saved.bytes, { op: 'inspect' })).index.marks[0].text,
    note.text,
  );
  for (const value of [
    { ...note, text: note.text + 'x' },
    { ...mark, kind: 'ink', points: new Array(200002).fill(50) },
    { ...mark, kind: 'highlight', points: [20, 30] },
    { ...mark, kind: 'image', alt: 'described', text: '' },
  ]) {
    await assert.rejects(write(bytes, { op: 'mark', page: 0, value }));
  }
  await assert.rejects(
    write(saved.bytes, { op: 'mark', page: 1, target: note.id }),
  );
  assert.deepEqual(bytes, fixture('A'));
});

test('filled groups and a visible signature survive independent reopening', async (t) => {
  const { write, dir } = await worker(t);
  let bytes = signable();
  const fields = async (source) =>
    (await write(source, { op: 'inspect' })).index.fields;
  const pixels = { width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) };
  const fill = async (source, label, value) => {
    const field = (await fields(source)).find((f) => f.label === label);
    return (
      await write(source, {
        op: 'field',
        id: field.id,
        value,
        appearances: field.sizes.map(([width, height]) => ({
          width,
          height,
          rgba: new Uint8Array(width * height * 4).fill(255),
        })),
      })
    ).bytes;
  };
  await assert.rejects(fill(signable(1), 'Name', 'Denied'));
  await assert.rejects(fill(bytes, 'Name', '01234567890'));
  await assert.rejects(fill(bytes, 'Choose', 'Invalid'));
  for (const [label, value] of [
    ['Name', 'Zoë'],
    ['Check', 'Yes'],
    ['Group', 'Yes'],
    ['Group', 'Other'],
    ['Choose', 'B'],
  ])
    bytes = await fill(bytes, label, value);
  bytes = (
    await write(bytes, {
      op: 'mark',
      page: 0,
      value: {
        ...mark,
        kind: 'signature',
        alt: 'described',
        text: 'Signed by Zoë',
      },
      pixels,
    })
  ).bytes;
  bytes = (
    await write(bytes, {
      op: 'mark',
      page: 0,
      value: { ...mark, id: 'gp-note', text: 'Review' },
    })
  ).bytes;
  bytes = (
    await write(bytes, {
      op: 'mark',
      page: 0,
      value: {
        ...mark,
        id: 'gp-image',
        rect: [90, 15, 120, 45],
        kind: 'image',
        alt: 'described',
        text: 'Diagram',
      },
      pixels,
    })
  ).bytes;
  bytes = (await write(bytes, { op: 'arrange', pages: [1, 0] })).bytes;
  const index = (await write(bytes, { op: 'inspect' })).index;
  assert.deepEqual(
    index.marks.map((m) => [m.text, m.page]),
    [
      ['Signed by Zoë', 1],
      ['Review', 1],
      ['Diagram', 1],
    ],
  );
  assert.deepEqual(
    index.fields.map((f) => f.value),
    ['Zoë', 'Yes', 'Other', 'B'],
  );
  assert.equal(index.marks[0].kind, 'signature');
  const path = join(dir, 'signed.pdf');
  await writeFile(path, bytes);
  const { stdout } = await run('qpdf', ['--json', path]);
  const data = JSON.parse(stdout);
  assert.ok(data.acroform.fields.some((f) => f.value === 'u:Zoë'));
  const objects = Object.values(data.qpdf[1])
    .map((o) => o.value)
    .filter((o) => o?.['/Subtype'] === '/Widget');
  assert.deepEqual(
    objects
      .filter((o) => o['/Parent'])
      .map((o) => o['/AS'])
      .sort(),
    ['/Off', '/Other'],
  );
  assert.ok(objects.every((o) => o['/AP']));
  assert.ok(objects.some((o) => o['/V'] === 'u:B' && o['/I'][0] === 1));
  const moved = { ...index.marks[0], rect: [30, 50, 120, 110] };
  bytes = (
    await write(bytes, { op: 'mark', page: 1, target: moved.id, value: moved })
  ).bytes;
  assert.deepEqual(
    (await write(bytes, { op: 'inspect' })).index.marks[0].rect,
    moved.rect,
  );
  bytes = (await write(bytes, { op: 'mark', page: 1, target: moved.id })).bytes;
  assert.deepEqual(
    (await write(bytes, { op: 'inspect' })).index.marks.map((m) => m.kind),
    ['note', 'image'],
  );
});

test('repeated text widgets keep distinct proportions and share equal-sized artwork', async (t) => {
  const { write, dir } = await worker(t);
  const source = new Uint8Array(
    serializePdfObjects(
      [
        '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] >> >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << >> /Annots [5 0 R 6 0 R 7 0 R] >>',
        '<< /FT /Tx /T (Repeated) /Ff 4096 /Kids [5 0 R 6 0 R 7 0 R] >>',
        ...['10 10 210 30', '10 40 60 140', '10 150 210 170'].map(
          (rect) =>
            '<< /Subtype /Widget /Type /Annot /P 3 0 R /Parent 4 0 R /Rect [' +
            rect +
            '] >>',
        ),
        '<< /Title (Repeated) >>',
      ],
      1,
      8,
    ),
  );
  const [field] = (await write(source, { op: 'inspect' })).index.fields;
  assert.deepEqual(field.sizes, [
    [600, 60],
    [150, 300],
  ]);
  const appearances = field.sizes.map(([width, height]) => ({
    width,
    height,
    rgba: new Uint8Array(width * height * 4).fill(255),
  }));
  const command = {
    op: 'field',
    id: field.id,
    value: 'A paragraph',
    appearances,
  };
  await assert.rejects(
    write(source, { ...command, appearances: appearances.slice(0, 1) }),
  );
  await assert.rejects(
    write(source, { ...command, appearances: appearances.slice().reverse() }),
  );
  const result = await write(source, command);
  const path = join(dir, 'repeated.pdf');
  await writeFile(path, result.bytes);
  const { stdout } = await run('qpdf', ['--json', path]);
  const objects = JSON.parse(stdout).qpdf[1];
  const images = Object.values(objects)
    .filter((o) => o.value?.['/Subtype'] === '/Widget')
    .map((o) => {
      const ref = o.value['/AP']['/N'];
      const im =
        objects['obj:' + ref].stream.dict['/Resources']['/XObject']['/Im'];
      const dict = objects['obj:' + im].stream.dict;
      return [dict['/Width'], dict['/Height']];
    });
  assert.deepEqual(images, [
    [600, 60],
    [150, 300],
    [600, 60],
  ]);
});
