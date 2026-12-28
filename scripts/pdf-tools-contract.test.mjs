import './pdf-writer.test.mjs';
// S059 executable contract. These probes run the locked generic library in Node
// on original fixtures. Native authority and real worker tests remain separate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { serializePdfObjects } from './generate-pdf-fixtures.mjs';
import { pdfPackageRoot, PDF_VERSION } from './prepare-pdf-assets.mjs';

const pdf = await import(
  pathToFileURL(join(pdfPackageRoot(), 'legacy/build/pdf.mjs')).href
);

async function withPdf(bytes, probe) {
  assert.equal(pdf.version, PDF_VERSION);
  const task = pdf.getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    useWasm: false,
    enableXfa: false,
    stopAtErrors: true,
  });
  try {
    return await probe(await task.promise);
  } finally {
    await task.destroy();
  }
}

test('extractPages keeps intended page identities through reorder and merge', async () => {
  const pair = (a, b) =>
    serializePdfObjects(
      [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
        ...[a, b].map(
          (width) =>
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} 400] /Resources << >> >>`,
        ),
        '<< /Title (Identity) >>',
      ],
      1,
      5,
    );
  const output = await withPdf(pair(111, 222), (doc) =>
    doc.extractPages([
      { document: null, pageIndices: [2, 0] },
      { document: new Uint8Array(pair(333, 444)), pageIndices: [1, 3] },
    ]),
  );
  await withPdf(output, async (doc) => {
    assert.equal(doc.numPages, 4);
    const widths = await Promise.all(
      [1, 2, 3, 4].map(async (n) => (await doc.getPage(n)).view[2]),
    );
    assert.deepEqual(widths, [222, 333, 111, 444]);
  });
});

test('saveDocument round trips a writable AcroForm field in the generic build', async () => {
  const source = serializePdfObjects(
    [
      '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /DA (/Helv 12 Tf 0 g) /DR << /Font << /Helv 6 0 R >> >> >> >>',
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Annots [4 0 R] /Resources << >> >>',
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (Original) /Rect [30 100 200 130] /P 3 0 R >>',
      '<< /Title (A form) >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ],
    1,
    5,
  );
  const bytes = await withPdf(source, async (doc) => {
    const [field] = (await doc.getFieldObjects()).get('name');
    assert.equal(field.value, 'Original');
    assert.equal(field.editable, true);
    doc.annotationStorage.setValue(field.id, { value: 'Updated' });
    return doc.saveDocument();
  });
  await withPdf(bytes, async (doc) => {
    assert.equal((await doc.getFieldObjects()).get('name')[0].value, 'Updated');
    assert.equal((await doc.getMetadata()).info.Title, 'A form');
    const [widget] = await (await doc.getPage(1)).getAnnotations();
    assert.equal(widget.hasAppearance, true);
    assert.deepEqual(widget.textContent, ['Updated']);
  });
});

test('provider receipt is scoped to a snapshot and cannot clear later edits', () => {
  const state = {
    owner: 'a',
    generation: 1,
    cursor: 'edit2',
    committed: 'base',
  };
  const ticket = { ...state };
  state.cursor = 'edit3';
  assert.equal(acceptReceipt(state, ticket, 'saved'), true);
  assert.equal(state.committed, 'edit2');
  assert.notEqual(state.cursor, state.committed);
  state.cursor = 'edit2'; // undo
  assert.equal(state.cursor, state.committed);
  state.cursor = 'edit3'; // redo
  assert.notEqual(state.cursor, state.committed);
  for (const status of ['conflict', 'cancelled', 'revoked', 'partial']) {
    assert.equal(acceptReceipt(state, { ...state }, status), false);
  }
  for (const change of [{ owner: 'b' }, { generation: ticket.generation }]) {
    assert.equal(acceptReceipt(state, { ...state, ...change }, 'saved'), false);
  }
  assert.equal(state.committed, 'edit2');
});

test('read-only source can produce a copy but cannot override format restrictions', () => {
  const grant = { write: false, read: true, canReplace: false };
  assert.equal(saveRoute(grant, []), 'saveAs');
  assert.equal(saveRoute({ ...grant, read: false }, []), 'denied');
  assert.equal(saveRoute({ ...grant, write: true }, []), 'saveAs');
  assert.equal(
    saveRoute({ ...grant, write: true, canReplace: true }, []),
    'save',
  );
  for (const block of [
    'dynamicXfa',
    'encryption',
    'signature',
    'permission',
    'lossy',
  ]) {
    assert.equal(saveRoute(grant, [block]), 'unsupported');
  }
});

test('integrity and base revision bind a private recovery snapshot', () => {
  const payload = {
    version: 1,
    baseDigest: digest('base'),
    timestamp: 1000,
    pages: ['source:2', 'source:1'],
    objects: [{ page: 'source:1', text: '東' }],
    assets: [],
    cursor: 'edit1',
    committed: 'base',
  };
  const encoded = JSON.stringify(payload);
  const checksum = digest(encoded);
  assert.deepEqual(recover(encoded, checksum, digest('base'), 2000), payload);
  const unsupported = JSON.stringify({ ...payload, version: 2 });
  assert.throws(
    () => recover(unsupported, digest(unsupported), digest('base'), 2000),
    /version/,
  );
  assert.throws(
    () => recover(encoded + ' ', checksum, digest('base'), 2000),
    /integrity/,
  );
  assert.throws(
    () => recover(encoded, checksum, digest('other'), 2000),
    /revision/,
  );
  assert.throws(
    () => recover(encoded, checksum, digest('base'), 1000 + 7 * 86400000),
    /expired/,
  );
});

// Minimal S059 decision tables. #229 must replace these examples with adapter
// conformance runs, including native receipts and fault injection.
function acceptReceipt(state, ticket, status) {
  if (
    status !== 'saved' ||
    state.owner !== ticket.owner ||
    state.generation !== ticket.generation
  )
    return false;
  state.committed = ticket.cursor;
  state.generation++; // A receipt consumes its operation ticket.
  return true;
}

function saveRoute(grant, blocked) {
  if (!grant.read) return 'denied';
  if (blocked.length) return 'unsupported';
  return grant.write && grant.canReplace ? 'save' : 'saveAs';
}

function digest(s) {
  return createHash('sha256').update(s).digest('hex');
}

function recover(encoded, checksum, baseDigest, now) {
  if (checksum !== digest(encoded)) throw new Error('integrity');
  const record = JSON.parse(encoded);
  if (record.version !== 1) throw new Error('version');
  if (record.baseDigest !== baseDigest) throw new Error('revision');
  if (now - record.timestamp >= 7 * 86400000) throw new Error('expired');
  return record;
}
