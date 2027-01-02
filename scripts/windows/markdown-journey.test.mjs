import assert from 'node:assert/strict';
import test from 'node:test';
import { pasteShape, verifyParagraph } from './markdown-journey.mjs';

test('both 2 MiB clipboard shapes require the exact updated preview', () => {
  for (const width of [8, 64]) {
    const payload = pasteShape(width);
    assert.equal(Buffer.byteLength(payload), 2 ** 21);
    assert.equal(payload.indexOf('\n'), width - 1);
    const paragraph = 'Example.' + payload.slice(0, -1);
    const receipt = verifyParagraph(paragraph, 'Example.' + payload);
    assert.equal(receipt.characters, 2097159);
    assert.equal(receipt.sha256.length, 64);
    for (const stale of [
      'Example.',
      paragraph.replace('A', 'B'),
      paragraph + 'A',
    ]) {
      assert.throws(() => verifyParagraph(stale, 'Example.' + payload));
    }
  }
});
