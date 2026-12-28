import { expect, it } from 'vitest';
import {
  appendSnapshot,
  currentPdf,
  moveCursor,
  pdfIndexes,
  initialHistory,
  commitPdf,
  pageIds,
} from './pdf-edits';

const bytes = new Uint8Array([1, 2]);
const original = initialHistory(bytes, pageIds('original', 3), 'a'.repeat(64));
it('tracks committed identity across eviction, branch, and cursor movement', () => {
  const reversed = appendSnapshot(
    original,
    bytes,
    [...currentPdf(original).pages].reverse(),
    false,
  );
  const saved = commitPdf(reversed, 'b'.repeat(64));
  const undo = moveCursor(saved, 'undo');
  expect(undo.committed).not.toBe(currentPdf(undo).id);
  expect(currentPdf(moveCursor(undo, 'redo')).id).toBe(saved.committed);
  const branch = appendSnapshot(undo, bytes, ['one'], false);
  expect(() => moveCursor(branch, 'redo')).toThrow();
  expect(currentPdf(branch).id).not.toBe(saved.committed);
  let latest = saved;
  for (let i = 0; i < 258; i++)
    latest = appendSnapshot(latest, bytes, ['one'], true);
  expect(latest.nodes).toHaveLength(257);
  expect(latest.evicted).toBe(true);
  expect(latest.committed).toBe(saved.committed);
});
it('resolves only unique nonempty surviving IDs and distinguishes duplicate imports', () => {
  const pages = currentPdf(original).pages;
  expect(pdfIndexes(pages, [pages[2], pages[0]])).toEqual([2, 0]);
  for (const ids of [[], [pages[0], pages[0]], pageIds('other', 1)])
    expect(() => pdfIndexes(pages, ids)).toThrow();
});
