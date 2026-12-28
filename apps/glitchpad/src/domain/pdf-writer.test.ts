import { afterEach, test, expect, vi } from 'vitest';
import {
  writePdfPages,
  pdfWriterInputLimit,
  PdfWriterError,
} from './pdf-writer';
const terminate = vi.fn();
let listener: (ev: MessageEvent) => void;
const postMessage = vi.fn();
class Probe {
  terminate = terminate;
  postMessage = postMessage;
  addEventListener(name: string, fun: (ev: MessageEvent) => void) {
    if (name === 'message') listener = fun;
  }
}
const request = () => ({
  source: Uint8Array.of(1),
  android: false,
  signal: new AbortController().signal,
  command: { op: 'arrange' as const, pages: [1, 0] },
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
test('bounds precede allocation and include every import', async () => {
  const create = vi.fn();
  vi.stubGlobal('Worker', create);
  await expect(
    writePdfPages({
      ...request(),
      android: true,
      command: {
        op: 'insert',
        before: 0,
        imports: [new Uint8Array(pdfWriterInputLimit(true))],
      },
    }),
  ).rejects.toBeInstanceOf(PdfWriterError);
  expect(create).not.toHaveBeenCalled();
});
test('cancellation and busy writer preserve the source and dispose the worker', async () => {
  vi.stubGlobal('Worker', Probe);
  const controller = new AbortController(),
    input = request();
  const pending = writePdfPages({ ...input, signal: controller.signal });
  await expect(writePdfPages(request())).rejects.toBeInstanceOf(PdfWriterError);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(terminate).toHaveBeenCalledOnce();
  expect(input.source[0]).toBe(1);
});
test('passes only selected bytes and leaves the caller snapshot attached', async () => {
  vi.stubGlobal('Worker', Probe);
  const buffer = Uint8Array.of(9, 3, 8),
    input = { ...request(), source: buffer.subarray(1, 2) };
  const pending = writePdfPages(input);
  expect(postMessage).toHaveBeenCalledOnce();
  const [{ source }] = postMessage.mock.calls[0] as [{ source: Uint8Array }];
  expect(source.buffer.byteLength).toEqual(1);
  expect(source[0]).toEqual(3);
  listener(
    new MessageEvent('message', {
      data: {
        type: 'glitchpad-pdf-result',
        bytes: Uint8Array.of(7),
        pageCount: 2,
        sourceCount: 2,
        importedCounts: [],
      },
    }),
  );
  await expect(pending).resolves.toMatchObject({ pageCount: 2 });
  expect(buffer).toEqual(Uint8Array.of(9, 3, 8));
});
test('ignores startup telemetry and treats invalid replies as failures', async () => {
  vi.stubGlobal('Worker', Probe);
  const pending = writePdfPages(request());
  listener(
    new MessageEvent('message', {
      data: { type: 'glitchpad-pdf-worker-ready' },
    }),
  );
  expect(terminate).not.toHaveBeenCalled();
  listener(
    new MessageEvent('message', {
      data: { type: 'glitchpad-pdf-result', error: 'private string' },
    }),
  );
  await expect(pending).rejects.toThrow(/^Could not/);
  expect(terminate).toHaveBeenCalledOnce();
});
