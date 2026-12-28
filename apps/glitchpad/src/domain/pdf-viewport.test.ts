import { expect, it } from 'vitest';
import {
  pageAtOffset,
  pdfGeometry,
  pageOffsets,
  continuousFits,
  anchoredPdfOffset,
} from './pdf-viewport';

it('keeps10000page navigation bounded and locates exact visible boundaries', () => {
  const offsets = pageOffsets(10000, 600, new Map([[1, 800]]));
  expect(offsets).toHaveLength(10001);
  expect(offsets[2]).toBe(1416);
  expect(pageAtOffset(offsets, 0)).toBe(0);
  expect(pageAtOffset(offsets, 608)).toBe(1);
  expect(pageAtOffset(offsets, offsets[10000])).toBe(9999);
  expect(pageAtOffset(offsets, -1)).toBe(0);
});
it('uses the actual host scroll ceiling instead of creating a clipped giant surface', () => {
  expect(continuousFits([0, 600, 1200], 1200)).toBe(true);
  expect(continuousFits([0, 600, 1201], 1200)).toBe(false);
});

it('preserves an unmeasured page50 command and user scroll position when estimates grow', () => {
  const previous = pageOffsets(100, 500, new Map());
  const next = pageOffsets(100, 900, new Map([[50, 900]]));
  expect(anchoredPdfOffset(previous, next, previous[50], 50)).toBe(next[50]);
  const user = anchoredPdfOffset(previous, next, previous[50] + 123);
  expect(pageAtOffset(next, user)).toBe(50);
  expect(user - next[50]).toBe(123);
});

const dimensions = new Map([
  [0, { width: 90, height: 180 }],
  [1, { width: 160, height: 80 }],
  [2, { width: 100, height: 100 }],
]);
it('pairs mixed rotations and leaves the odd last page alone', () => {
  const g = pdfGeometry(
    3,
    'spread',
    false,
    { width: 300, height: 200 },
    dimensions,
  );
  expect(g.offsets).toEqual([0, 188, 296]);
  expect(g.position(1).left - g.position(0).left).toBe(98);
  expect(g.position(2)).toEqual({ left: 100, top: 188 });
  expect(g.group(1)).toBe(0);
  expect(g.group(2)).toBe(1);
});
it('keeps cover and horizontal spreads disjoint at custom zoom', () => {
  const g = pdfGeometry(
    4,
    'cover',
    true,
    { width: 200, height: 180 },
    dimensions,
  );
  expect(g.offsets).toEqual([0, 208, 484, 692]);
  expect(g.position(2).left).toBe(376);
  expect(g.group(0)).toBe(0);
  expect(g.group(2)).toBe(1);
  expect(g.first(2)).toBe(3);
  expect(g.window(208, 200, true)).toEqual({
    start: 1,
    end: 2,
    overflow: false,
  });
});
it('limits 10000-page windows, respects reduced cache and detects tiny-page overload', () => {
  const g = pdfGeometry(
    10000,
    'continuous',
    false,
    { width: 200, height: 180 },
    new Map(),
  );
  expect(g.window(188, 180, false)).toEqual({
    start: 0,
    end: 2,
    overflow: false,
  });
  expect(g.window(188, 180, true)).toEqual({
    start: 1,
    end: 1,
    overflow: false,
  });
  expect(g.window(0, 5000, false).overflow).toBe(true);
  expect(g.window(g.offsets[9999], 180, false).end).toBe(9999);
});
