/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  officeParts,
  pack,
  relation,
  relationships,
} from '../test/docx-fixture';
import { convertDocx, toSemantic } from './docx-conversion';
import { preparePackage } from './docx-package';
import { reportFor, OFFICE_LIMITS } from './docx-contract';
import corpus from '../../../../fixtures/docx/manifest.json';

it.each(corpus.files)(
  'reads original mode $mode with matching source and semantics',
  async (row) => {
    const bytes = new Uint8Array(
      readFileSync(
        resolve(import.meta.dirname, '../../../../fixtures/docx', row.name),
      ),
    );
    expect(createHash('sha256').update(bytes).digest('hex')).toEqual(
      row.sha256,
    );
    const doc = await convertDocx(bytes, 'desktop');
    const content = JSON.stringify(doc.tree);
    expect(doc.report).toMatchObject({
      changes: row.mode === 14,
      headings: 1,
      tables: 1,
      notes: 2,
      media: 1,
    });
    for (const text of [
      'Field notes Ω',
      'Field source',
      'Final note',
      'Sample pixel',
      'Trees',
      'After field',
      'Birch',
      '"tagName":"ul"',
      '"tagName":"th"',
    ])
      expect(content).toContain(text);
    expect(content).not.toContain('INERT');
    expect(doc.report.properties.some((p) => p.name === 'Owner')).toBe(true);
    const categories = doc.report.omissions.map((o) => o.category);
    expect(categories).toContain('instrText');
    if (row.mode === 14) {
      expect(content).toContain('Inserted');
      expect(content).not.toContain('Deleted');
      expect(content).toContain('עברית 文本');
      expect(categories).toEqual(expect.arrayContaining(['ins', 'del']));
    }
    if (row.mode === 15) {
      expect(content).toContain('After equation');
      expect(categories).toContain('oMath');
    }
    expect((await convertDocx(bytes, 'android')).tree).toEqual(doc.tree);
  },
);

it('rejects mutations of ZIP signatures, truncated records, XML depth and relationship roles', () => {
  const b = pack(),
    central = new DataView(b.buffer).getUint32(b.length - 6, true);
  for (const start of [0, central, b.length - 22])
    for (let bit = 0; bit < 32; bit++) {
      const m = b.slice();
      m[start + (bit >> 3)] ^= 1 << (bit & 7);
      expect(() => preparePackage(m, 'android')).toThrow();
    }
  for (let i = 1; i <= 32; i++)
    expect(() => preparePackage(b.slice(0, -i), 'desktop')).toThrow();
  for (const n of [65, 66, 128, 512]) {
    const p = officeParts();
    p['custom.xml'] = '<a>'.repeat(n) + '</a>'.repeat(n);
    expect(() => preparePackage(pack(p, 0), 'android')).toThrow('limit');
  }
  for (const role of ['footnotes', 'endnotes', 'numbering', 'styles']) {
    const p = officeParts(),
      rels = 'word/_rels/document.xml.rels';
    p[rels] = String(p[rels]).replace('/' + role + '"', '/unknown"');
    expect(() => preparePackage(pack(p), 'desktop')).toThrow();
  }
});

it('bounds traversal, including chains through non-rendered parts', () => {
  const parts = officeParts();
  for (let i = 0; i <= 21; i++) {
    parts['extra' + i + '.xml'] = '<extra/>';
    if (i)
      parts['_rels/extra' + (i - 1) + '.xml.rels'] = relationships(
        relation('next', 'customXml', 'extra' + i + '.xml'),
      );
  }
  expect(() => preparePackage(pack(parts), 'desktop')).toThrow('limit');
});

it('confines metadata and sanitizer mutations to inert bounded text', () => {
  for (const size of [1, 255, 256, 257, 2048]) {
    const p = officeParts(),
      key = 'docProps/custom.xml';
    p[key] = String(p[key]).replace('Local', 'x'.repeat(size));
    const prop = preparePackage(pack(p, 0), 'desktop').report.properties.find(
      (v) => v.name === 'Owner',
    );
    expect(prop?.value.length).toBe(Math.min(256, size + 7));
  }
  for (const scheme of [
    'javascript:',
    'data:',
    'file:',
    'vbscript:',
    'JaVaScRiPt:',
  ]) {
    const tree = toSemantic(
      '<p onclick="bad()"><a href="' +
        scheme +
        'bad()">text</a><script>bad()</script><iframe src="https://example.invalid"></iframe></p>',
      reportFor(1),
      [],
    );
    expect(JSON.stringify(tree)).toContain('text');
    expect(JSON.stringify(tree)).not.toMatch(/onclick|iframe|script|bad\(/iu);
  }
});
it('omits over-budget image parts and preserves bytes through the inclusive boundary', () => {
  for (const delta of [-1, 0, 1]) {
    const p = officeParts();
    p['word/media/pixel.png'] = new Uint8Array(OFFICE_LIMITS.image + delta);
    const report = preparePackage(pack(p, 0), 'android').report;
    expect(
      report.omissions.some((o) => o.category === 'Image byte limit'),
    ).toBe(delta > 0);
  }
});
