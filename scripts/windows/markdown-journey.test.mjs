import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import {
  attach,
  loopbackPort,
  pasteShape,
  verifyParagraph,
} from './markdown-journey.mjs';

test('rejects a browser endpoint on a different port without attaching', async () => {
  const port = await loopbackPort();
  const server = createServer((req, res) => {
    assert.equal(req.url, '/json/version');
    res.end(
      JSON.stringify({
        webSocketDebuggerUrl: 'ws://127.0.0.1:1/devtools/browser/other',
      }),
    );
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  try {
    await assert.rejects(attach(port, { exitCode: null }), {
      code: 'ERR_ASSERTION',
    });
  } finally {
    server.close();
  }
});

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
