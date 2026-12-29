import { describe, it, expect } from 'vitest';
import {
  pagePoint,
  viewPoint,
  reshape,
  pointBounds,
  strokeBounds,
  type Box,
  type Mark,
} from '../domain/pdf-markup';

describe('markup geometry', () => {
  const crop: Box = [-20, 30, 380, 230];
  it('uses the visible crop at every quarter turn and zoom', () => {
    for (const angle of [0, 90, 180, 270]) {
      const pt = pagePoint(crop, angle, 0.25, 0.75);
      expect(viewPoint(crop, angle, ...pt)).toEqual([0.25, 0.75]);
    }
    expect(pagePoint(crop, 90, 0, 0)).toEqual([-20, 30]);
    expect(pagePoint(crop, 270, 0, 0)).toEqual([380, 230]);
  });
  for (const kind of ['ink', 'marker'] as const) {
    it(
      'recomputes ' +
        kind +
        ' bounds for the final width without moving the path',
      () => {
        const points = [10, 100, 50, 100];
        const mark = { kind, rect: [9, 99, 51, 101], points, size: 24 } as Mark;
        const thick = strokeBounds(mark, crop);
        expect(thick.rect).toEqual([-2, 88, 62, 112]);
        expect(thick.points).toEqual(points);
        expect(strokeBounds({ ...thick, size: 4 }, crop).rect).toEqual([
          8, 98, 52, 102,
        ]);
        expect(
          strokeBounds({ ...mark, points: [-20, 31, 378, 230] }, crop).rect,
        ).toEqual(crop);
      },
    );
  }
  it('moves and scales all stroke points, clamps padding at the crop', () => {
    const points = [-20, 31, 20, 71];
    expect(pointBounds(points, crop, 3)).toEqual([-20, 30, 23, 74]);
    const mark = { rect: [-20, 31, 20, 71], points } as Mark;
    expect(reshape(mark, [10, 20, 90, 60]).points).toEqual([10, 20, 90, 60]);
    expect(mark.points).toEqual(points);
  });
});
