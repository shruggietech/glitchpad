import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocxArticle } from '../components/DocxArticle';
import { describe, expect, it } from 'vitest';
import {
  officeParts,
  pack,
  paragraph,
  relation,
  relationships,
} from '../test/docx-fixture';
import { convertDocx } from './docx-conversion';
import { OFFICE_LIMITS } from './docx-contract';
import { directory, expand } from './docx-archive';
import { preparePackage } from './docx-package';

describe('office contract v1', () => {
  it('preserves semantic structure and inert properties', async () => {
    const doc = await convertDocx(pack(), 'desktop');
    const content = JSON.stringify(doc.tree);
    for (const name of [
      'h1',
      'caption',
      'table',
      'th',
      'ul',
      'strong',
      'br',
      'img',
      'li',
    ])
      expect(content).toContain('"tagName":"' + name + '"');
    for (const value of [
      'Field source',
      'Final note',
      'Trees',
      'Sample pixel',
      'Field notes Ω',
      'After field',
      'office-image-0',
      'https://example.invalid/',
    ])
      expect(content).toContain(value);
    expect(content).not.toContain('INERT');
    expect(doc.media).toHaveLength(1);
    expect(doc.media[0]).toBeInstanceOf(ArrayBuffer);
    expect(doc.report).toMatchObject({
      headings: 1,
      tables: 1,
      notes: 2,
      media: 1,
    });
    expect(doc.report.properties).toContainEqual({
      name: 'Owner',
      type: 'lpwstr',
      source: 'custom',
      value: '<b>Local</b>',
    });
    expect(doc.report.omissions).toContainEqual({
      category: 'instrText',
      part: 'word/document.xml',
      count: 1,
    });
    expect((await convertDocx(pack(), 'android')).tree).toEqual(doc.tree);
  });
  it('keeps alternative text when the package gate excludes image bytes', async () => {
    const parts = officeParts();
    parts['word/media/pixel.png'] = new Uint8Array(OFFICE_LIMITS.image + 1);
    // Store without deflation to isolate the image bound from the ratio gate.
    const { tree, report, media } = await convertDocx(
      pack(parts, 0),
      'android',
    );
    expect(media).toHaveLength(0);
    expect(report.omissions).toContainEqual({
      category: 'Image byte limit',
      part: 'word/media/pixel.png',
      count: 1,
    });
    const html = renderToStaticMarkup(
      createElement(DocxArticle, {
        prefix: 'word-',
        doc: { tree, report, images: [], dispose: () => undefined },
        navigate: () => undefined,
      }),
    );
    expect(html).toContain('[Image omitted: Sample pixel]');
    expect(html).toContain('After field');
  });
  it('retains text but withholds blocked links', async () => {
    const p = officeParts();
    p['word/_rels/document.xml.rels'] = String(
      p['word/_rels/document.xml.rels'],
    ).replace('https://example.invalid/', 'javascript:alert(1)');
    const doc = await convertDocx(pack(p), 'desktop');
    expect(JSON.stringify(doc.tree)).not.toContain('javascript:');
    expect(
      doc.report.omissions.some((x) => x.category === 'Blocked link'),
    ).toBe(true);
  });
  it.each([
    ['../escape.xml', 'x'],
    ['word/Document.xml', 'x'],
    ['word/vbaProject.bin', 'x'],
    ['word/document.xml', '<incomplete>'],
    ['word/document.xml', '<!DOCTYPE x><x/>'],
    [
      'word/_rels/document.xml.rels',
      relationships(
        relation(
          'r',
          'image',
          'https://example.invalid/',
          'TargetMode="External"',
        ),
      ),
    ],
    [
      'word/_rels/document.xml.rels',
      relationships(relation('r', 'officeDocument', 'document.xml')),
    ],
    [
      'word/_rels/document.xml.rels',
      relationships(
        relation('r', 'style', 'styles.xml') +
          relation('r', 'note', 'footnotes.xml'),
      ),
    ],
    [
      '_rels/.rels',
      relationships(relation('main', 'officeDocument', '../word/document.xml')),
    ],
    ['[Content_Types].xml', '<Types/>'],
  ])('refuses invalid package part %s', (name, value) => {
    expect(() =>
      preparePackage(pack({ ...officeParts(), [name]: value }), 'android'),
    ).toThrow();
  });
  it('checks ratio, CRC, local agreement, encryption and output allocation', () => {
    expect(() =>
      directory(pack({ 'big.xml': 'A'.repeat(256000) }), 'desktop'),
    ).toThrow('limit');
    const bytes = pack(),
      row = directory(bytes, 'desktop')[0];
    expect(() => expand(bytes, row, row.size - 1)).toThrow('limit');
    expect(() => expand(bytes, { ...row, crc: 0 }, row.size)).toThrow();
    const v = new DataView(bytes.buffer),
      central = v.getUint32(bytes.length - 6, true);
    v.setUint16(central + 8, 1, true);
    expect(() => directory(bytes, 'android')).toThrow('encrypted');
    expect(() =>
      directory(bytes.subarray(0, bytes.length - 3), 'desktop'),
    ).toThrow();
    expect(OFFICE_LIMITS.input).toBe(134217728);
  });
  it.each(['missing', 'web'])(
    'binds media to the correct owner and relationship kind (%s)',
    (id) => {
      const p = officeParts();
      p['word/document.xml'] = String(p['word/document.xml']).replace(
        'r:embed="pixel"',
        'r:embed="' + id + '"',
      );
      expect(() => preparePackage(pack(p), 'desktop')).toThrow();
    },
  );
  it('preserves nested tables and rejects excessive nesting', async () => {
    const table = (inner: string) =>
      '<w:tbl><w:tr><w:tc>' + inner + '</w:tc></w:tr></w:tbl>';
    let body = table(table(paragraph('Nested')));
    const doc = await convertDocx(pack(officeParts(body)), 'desktop');
    expect(doc.report.tables).toBe(2);
    expect(JSON.stringify(doc.tree)).toContain('Nested');
    for (let i = 0; i < 24; i++) body = table(body);
    expect(() => preparePackage(pack(officeParts(body)), 'android')).toThrow(
      'limit',
    );
  });
  it('rejects relationship cycles', () => {
    const parts = officeParts(paragraph('Valid neighbor'));
    parts['word/_rels/styles.xml.rels'] = relationships(
      relation('loop', 'style', 'document.xml'),
    );
    expect(() => preparePackage(pack(parts), 'desktop')).toThrow('blocked');
  });
});
