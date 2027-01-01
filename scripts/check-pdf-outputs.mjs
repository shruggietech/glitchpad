// Independent readers for generated test documents only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
const run = (tool, ...args) =>
  execFileSync(tool, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  });
const report = {
  readers: [run('qpdf', '--version').toString().split('\n')[0]],
  files: [],
};
for (const name of process.argv.length > 3
  ? process.argv.slice(3)
  : [
      'authored.pdf',
      'exported.pdf',
      'merged.pdf',
      'signed.pdf',
      'edited.pdf',
    ]) {
  const path = join(root, name);
  run('qpdf', '--check', path);
  const data = JSON.parse(run('qpdf', '--json', path));
  const values = Object.values(data.qpdf[1])
    .map((o) => o.value)
    .filter(Boolean);
  const marks = values.filter((v) => v['/GPKind']);
  const text = run('pdftotext', path, '-').toString();
  const receipt = {
    name,
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    pages: data.pages.length,
  };
  report.files.push(receipt);
  if (name === 'merged.pdf' || name === 'exported.pdf') {
    const order = name === 'merged.pdf' ? [2, 5, 6, 4, 1, 3] : [2, 1, 3];
    assert.equal(data.pages.length, order.length);
    assert.deepEqual(
      Array.from(text.matchAll(/compatibility page (\d+)/g), (m) =>
        Number(m[1]),
      ),
      order,
    );
    receipt.order = order;
    continue;
  }
  const expected =
    name === 'authored.pdf'
      ? {
          note: 'Review here',
          text: 'Review copy',
          highlight: 'Opening words',
          image: 'Two pixels',
          ink: '',
        }
      : name === 'signed.pdf'
        ? { signature: ['Typed', 'Drawn', 'Imported'] }
        : { signature: 'Signed', note: 'Reviewed' };
  const entries = Object.entries(expected).flatMap(([k, v]) =>
    [v].flat().map((t) => k + '=' + t),
  );
  assert.deepEqual(
    marks
      .map((m) => m['/GPKind'].slice(2) + '=' + m['/Contents'].slice(2))
      .sort(),
    entries.sort(),
  );
  for (const m of marks)
    assert.ok(data.qpdf[1]['obj:' + m['/AP']['/N']]?.stream);
  receipt.annotations = entries;
  if (name === 'authored.pdf') {
    assert.match(text, /compatibility page 1/);
    assert.ok(
      values.some((o) => o['/S'] === '/Figure' && o['/Alt'] === 'u:Two pixels'),
    );
  } else {
    const fields = Object.fromEntries(
      data.acroform.fields.map((f) => [f.fullname, f.value]),
    );
    assert.equal(fields.Name, 'u:Ada');
    if (name === 'signed.pdf')
      assert.deepEqual(fields, {
        Name: 'u:Ada',
        Check: '/Yes',
        Group: '/Other',
        Choose: 'u:B',
      });
    // Inspect actual rendered ink in each signature region at 72 dpi.
    const image = run('pdftoppm', '-singlefile', '-r', '72', '-gray', path);
    const header = 'P5\n300 400\n255\n';
    assert.equal(image.subarray(0, header.length).toString(), header);
    for (const m of marks.filter((m) => m['/GPKind'] === 'u:signature')) {
      const [x, y, r, t] = m['/Rect'];
      let dark = 0;
      for (let j = Math.ceil(400 - t); j < 400 - y; j++)
        for (let i = Math.ceil(x); i < r; i++)
          if (image[header.length + j * 300 + i] < 220) dark++;
      assert.ok(dark > 5, 'missing signature appearance ' + m['/Contents']);
    }
  }
}
writeFileSync(
  join(root, 'independent-readback.json'),
  JSON.stringify(report, null, 2) + '\n',
);
console.log('Verified PDF outputs:', report.files.length);
