import { describe, expect, it } from 'vitest';
import { fitFieldLines } from './pdf-field-lines';
describe('multiline field appearances', () => {
  const measure = (text: string, size: number) =>
    Array.from(text).length * size;
  it('uses available height before shrinking a paragraph', () => {
    const layout = fitFieldLines(
      'Alpha beta gamma delta',
      100,
      52,
      20,
      true,
      measure,
    );
    expect(layout.lines).toEqual(['Alpha beta', 'gamma', 'delta']);
    expect(layout.size).toBe(10);
  });
  it('keeps explicit blank lines and wraps unbroken Unicode without splitting surrogate pairs', () => {
    expect(
      fitFieldLines('a\n\n🌕🌕🌕', 20, 52, 10, true, measure).lines,
    ).toEqual(['a', '', '🌕🌕', '🌕']);
    expect(fitFieldLines('one two', 28, 52, 10, false, measure)).toEqual({
      size: 4,
      lines: ['one two'],
    });
    expect(() => fitFieldLines('long', 1, 1, 10, true, measure)).toThrow();
  });
});
