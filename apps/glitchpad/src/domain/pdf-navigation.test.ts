import { describe, it, expect } from 'vitest';
import {
  boundedOutline,
  destinationShape,
  destinationPoint,
  pageMatches,
  selectPdfMatch,
  capturePdfSelection,
  restorePdfSelection,
} from './pdf-navigation';
describe('PDF navigation bounds', () => {
  it('retains selection by page and text run when the layout replaces canvases', () => {
    const pane = document.createElement('div');
    document.body.append(pane);
    const make = () => {
      const sheet = document.createElement('div');
      sheet.dataset.pdfPage = '3';
      const span = document.createElement('span');
      span.dataset.pdfTextOffset = '10';
      span.textContent = 'reader';
      sheet.append(span);
      pane.replaceChildren(sheet);
      return span.firstChild!;
    };
    const node = make();
    const range = document.createRange();
    range.setStart(node, 1);
    range.setEnd(node, 5);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    const saved = capturePdfSelection(pane)!;
    make();
    expect(restorePdfSelection(pane, saved)).toBe(true);
    expect(sel.toString()).toBe('eade');
    pane.replaceChildren();
    expect(restorePdfSelection(pane, saved)).toBe(false);
    pane.remove();
  });
  it('keeps document order and bounds cycles, depth and node count', () => {
    const child = { title: 'Child', dest: 'child', items: [] as unknown[] };
    const first = { title: 'First', dest: 'first', items: [child] };
    child.items.push(first);
    const result = boundedOutline([first, { title: 'Last', dest: 'last' }]);
    expect(result.rows.map((row) => row.title)).toEqual([
      'First',
      'Child',
      'Last',
    ]);
    expect(result.limited).toBe(true);
    expect(
      boundedOutline(Array.from({ length: 5000 }, () => ({ title: 'Page' })))
        .rows,
    ).toHaveLength(4096);
  });
  it('refuses malformed destinations without guessing coordinates', () => {
    for (const input of [
      null,
      [],
      [0, { name: 'XYZ' }, NaN, 0, null],
      [0, { name: 'Launch' }],
      [0, { name: 'Fit' }, 'extra'],
    ])
      expect(() => destinationShape(input)).toThrow('invalid_destination');
    expect(destinationPoint('XYZ', [12, 45, null], 2)).toEqual({
      page: 2,
      x: 12,
      y: 45,
    });
    expect(destinationShape([0, { name: 'Fit' }]).mode).toBe('Fit');
  });
  it('preserves original offsets after Unicode case expansion and treats query syntax literally', () => {
    expect(
      pageMatches('İ cats CATS', 'cats', 0, 10).map((hit) => [
        hit.offset,
        hit.text,
      ]),
    ).toEqual([
      [2, 'cats'],
      [7, 'CATS'],
    ]);
    expect(
      pageMatches('İ a+b aab', 'a+b', 0, 10).map((hit) => [
        hit.offset,
        hit.text,
      ]),
    ).toEqual([[2, 'a+b']]);
  });
  it('returns bounded ordered search results with context', () => {
    expect(pageMatches('One match. Another MATCH.', 'match', 4, 1)).toEqual([
      {
        page: 4,
        offset: 4,
        text: 'match',
        context: 'One match. Another MATCH.',
      },
    ]);
    expect(pageMatches('aaa', '', 0, 10)).toEqual([]);
  });
});

it('selects later occurrences and maps extraction separators without choosing the first match again', () => {
  const layer = document.createElement('div');
  layer.innerHTML =
    '<span data-pdf-text-offset="0">cats first cats</span><span data-pdf-text-offset="17">cats second</span>';
  document.body.append(layer);
  try {
    expect(
      selectPdfMatch(layer, { page: 0, offset: 11, text: 'cats', context: '' }),
    ).toBe(true);
    let range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer).toBe(layer.children[0].firstChild);
    expect(range.startOffset).toBe(11);
    expect(range.toString()).toBe('cats');
    expect(
      selectPdfMatch(layer, { page: 0, offset: 17, text: 'cats', context: '' }),
    ).toBe(true);
    range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer).toBe(layer.children[1].firstChild);
    expect(range.startOffset).toBe(0);
  } finally {
    window.getSelection()?.removeAllRanges();
    layer.remove();
  }
});
