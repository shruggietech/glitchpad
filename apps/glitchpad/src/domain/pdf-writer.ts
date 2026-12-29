import { PDF_LIMITS } from './pdf-contract';

import type { MarkEdit, FieldEdit, MarkIndex } from './pdf-markup';
// An edit stages both source and result. Reserve room for the worker's graph,
// transfer copies, bounded decoded streams and serializer buffers.
export function pdfWriterInputLimit(android: boolean): number {
  return (android ? 8 : 16) * 1024 * 1024;
}
export type PdfPageCommand =
  | MarkEdit
  | FieldEdit
  | { op: 'inspect' }
  | { op: 'arrange' | 'export'; pages: readonly number[] }
  | { op: 'insert'; before: number; imports: readonly Uint8Array[] };
export interface PdfWriterResult {
  bytes: Uint8Array;
  index?: MarkIndex;
  sourceCount: number;
  pageCount: number;
  importedCounts: number[];
}
type Request = {
  source: Uint8Array;
  command: PdfPageCommand;
  android: boolean;
  signal: AbortSignal;
};
const failures = {
  busy: 'Another PDF is being prepared. Try again when it finishes.',
  size: 'This edit exceeds the PDF writer’s memory or page limit.',
  protected:
    'Editing could invalidate a digital signature or remove encryption. This PDF cannot be edited.',
  relationship:
    'This change would break PDF links, forms, or structure. Keep related pages together.',
  unsupported:
    'This PDF contains unsupported features such as dynamic forms or actions. No changes were made.',
  failed: 'Could not verify this edit. No PDF was written.',
};
export class PdfWriterError extends Error {
  constructor(code: unknown) {
    super(
      typeof code === 'string' && Object.hasOwn(failures, code)
        ? failures[code as keyof typeof failures]
        : failures.failed,
    );
  }
}
let active = false;
const count = (n: number) =>
  Number.isSafeInteger(n) && n > 0 && n <= PDF_LIMITS.pages;
function isResult(
  value: Partial<PdfWriterResult>,
  limit: number,
  command: PdfPageCommand,
): value is PdfWriterResult {
  const { bytes, sourceCount, pageCount, importedCounts } = value;
  if (
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > limit ||
    !sourceCount ||
    !pageCount ||
    !count(sourceCount) ||
    !count(pageCount) ||
    !Array.isArray(importedCounts) ||
    !importedCounts.every(count)
  )
    return false;
  if (
    command.op === 'inspect' ||
    command.op === 'mark' ||
    command.op === 'field'
  )
    return (
      pageCount === sourceCount &&
      !importedCounts.length &&
      (command.op !== 'inspect' || !!value.index)
    );
  return command.op === 'insert'
    ? importedCounts.length === command.imports.length &&
        pageCount === importedCounts.reduce((a, b) => a + b, sourceCount)
    : importedCounts.length === 0 &&
        pageCount === command.pages.length &&
        pageCount <= sourceCount;
}
export async function writePdfPages({
  source,
  command,
  android,
  signal,
}: Request): Promise<PdfWriterResult> {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (active) throw new PdfWriterError('busy');
  const limit = pdfWriterInputLimit(android);
  const imports = command.op === 'insert' ? command.imports : [];
  if (
    !source.length ||
    imports.length > PDF_LIMITS.pages ||
    imports.reduce((n, b) => n + b.length, source.length) > limit ||
    ('pages' in command && !count(command.pages.length)) ||
    (command.op === 'field' &&
      (command.appearances ?? []).reduce((sum, p) => sum + p.rgba.length, 0) >
        limit) ||
    (command.op === 'mark' && (command.pixels?.rgba.length ?? 0) > limit)
  )
    throw new PdfWriterError('size');
  active = true;
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    // Reuse the locked reader bundle and host worker CSP in a fresh, one-shot
    // realm. Structured cloning keeps the session's original buffers attached.
    const port = new Worker(new URL('./pdf-worker.ts', import.meta.url), {
      name: 'glitchpad-pdf-writer',
    });
    worker = port;
    return await new Promise<PdfWriterResult>((resolve, reject) => {
      const fail = () => reject(new PdfWriterError('failed'));
      cancel = () => reject(new DOMException('Cancelled', 'AbortError'));
      signal.addEventListener('abort', cancel, { once: true });
      port.addEventListener('error', fail);
      port.addEventListener('messageerror', fail);
      port.addEventListener(
        'message',
        (
          event: MessageEvent<
            Partial<PdfWriterResult> & { type?: string; error?: unknown }
          >,
        ) => {
          const data = event.data;
          if (data?.type !== 'glitchpad-pdf-result') return;
          if (!isResult(data, limit, command))
            reject(new PdfWriterError(data.error));
          else resolve(data);
        },
      );
      timer = setTimeout(fail, 30000);
      // A typed-array view can be a tiny slice of a much larger buffer.
      // Clone exactly the selected bytes before crossing the worker boundary.
      const whole = (value: Uint8Array) =>
        value.byteLength === value.buffer.byteLength
          ? value
          : new Uint8Array(value);
      port.postMessage({
        type: 'glitchpad-pdf-write',
        source: whole(source),
        command:
          command.op === 'insert'
            ? { ...command, imports: command.imports.map(whole) }
            : command,
        limit,
      });
    });
  } catch (error) {
    if (error instanceof PdfWriterError || signal.aborted) throw error;
    throw new PdfWriterError('failed');
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    clearTimeout(timer);
    worker?.terminate();
    active = false;
  }
}
