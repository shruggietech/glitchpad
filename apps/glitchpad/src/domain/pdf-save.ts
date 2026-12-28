import { invoke } from '@tauri-apps/api/core';
import {
  pickerCancelled,
  saveFailureReason,
} from './android-authoring-gateway';

import type { NativeInvoke } from './android-restoration-gateway';
import {
  externalRevisionMatches,
  type AndroidSourceSummary,
  type DesktopSourceSummary,
  type ExternalRevision,
  type RevalidationResult,
  type ShellSession,
} from './contracts';
import type { LargeTextGateway } from './large-text-gateway';
import { PDF_LIMITS, PdfFailure, pdfPlatform } from './pdf-contract';
import {
  createPdfSession,
  createPdfSourceLease,
  identifyPdfSource,
} from './pdf-source-gateway';
import { pdfWriterInputLimit } from './pdf-writer';
import { encodePdfBytes } from './pdf-edits';
import { createRequestId } from './request-id';

type Summary = DesktopSourceSummary | AndroidSourceSummary;
const androidHost = (s: ShellSession) => pdfPlatform(s) === 'android';
export const pdfSaveLimit = pdfWriterInputLimit(false);
export const pdfEditLimit = (s: ShellSession) =>
  pdfWriterInputLimit(androidHost(s));

function checkBounds(length: number, maximum: number) {
  if (
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    !Number.isSafeInteger(maximum) ||
    length > maximum
  )
    throw new Error('budget_exceeded');
}

function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new PdfFailure('cancelled');
}

async function release(sourceId: string, android: boolean, call: NativeInvoke) {
  await call(android ? 'close_android_source' : 'close_desktop_source', {
    sourceId,
  });
}

// The single Android spool can already belong to the visible reader.
// A temporary sequential stream probes one extra byte to reject truncated input.
async function streamPdfBytes(
  session: ShellSession,
  maximum: number,
  signal: AbortSignal,
  call: NativeInvoke,
) {
  const sourceId = session.source_id;
  const limit = session.source.byte_length ?? maximum;
  checkBounds(limit, maximum);
  const stream = (await call('open_android_stream', {
    sourceId,
    offset: 0,
    totalBudget: limit + 1,
  })) as {
    stream_id: string;
    source_id: string;
    external_revision: ExternalRevision;
  };
  const streamId = stream.stream_id;
  try {
    if (
      stream.source_id !== sourceId ||
      !session.external_revision ||
      !externalRevisionMatches(
        stream.external_revision,
        session.external_revision,
      )
    )
      throw new PdfFailure('source_changed');
    const bytes = new Uint8Array(limit);
    let offset = 0;
    for (;;) {
      checkActive(signal);
      const length = Math.min(PDF_LIMITS.rangeBytes, limit - offset + 1);
      const part = (await call('read_android_stream', {
        streamId,
        length,
      })) as {
        source_id: string;
        offset: number;
        bytes: number[];
        end_of_source: boolean;
      };
      if (
        part.source_id !== sourceId ||
        part.offset !== offset ||
        !Array.isArray(part.bytes) ||
        part.bytes.length > length ||
        !part.bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)
      )
        throw new PdfFailure('source_changed');
      if (offset + part.bytes.length > limit)
        throw new Error('budget_exceeded');
      bytes.set(part.bytes, offset);
      offset += part.bytes.length;
      if (part.end_of_source) {
        if (
          !offset ||
          (session.source.byte_length !== null && limit !== offset)
        )
          throw new PdfFailure('source_changed');
        return offset === limit ? bytes : bytes.slice(0, offset);
      }
      if (!part.bytes.length) throw new PdfFailure('source_changed');
    }
  } finally {
    await call('close_android_stream', { streamId });
  }
}

async function rangePdfBytes(
  session: ShellSession,
  maximum: number,
  signal: AbortSignal,
  call: NativeInvoke,
  ranges?: LargeTextGateway,
) {
  const lease = await createPdfSourceLease(session, call, ranges, { signal });
  try {
    checkActive(signal);
    checkBounds(lease.length, maximum);
    const bytes = new Uint8Array(lease.length);
    for (
      let offset = 0;
      offset < lease.length;
      offset += PDF_LIMITS.rangeBytes
    ) {
      checkActive(signal);
      const size = Math.min(PDF_LIMITS.rangeBytes, lease.length - offset);
      bytes.set(await lease.read(offset, size, signal), offset);
    }
    return bytes;
  } finally {
    await lease.close();
  }
}

/** Read only revision-bound chunks. Revalidate again after the last range. */
export async function readPdfBytes(
  session: ShellSession,
  maxBytes: number,
  signal: AbortSignal,
  call: NativeInvoke = invoke,
  ranges?: LargeTextGateway,
): Promise<Uint8Array> {
  checkActive(signal);
  const maximum = Math.min(maxBytes, pdfEditLimit(session));
  if (session.source.byte_length !== null)
    checkBounds(session.source.byte_length, maximum);
  if (
    session.source_state !== 'available' ||
    !session.source.capabilities.read ||
    !session.external_revision ||
    !session.source_id
  )
    throw new PdfFailure('source_changed');
  const bytes =
    androidHost(session) &&
    (!session.source.capabilities.seek || session.source.byte_length === null)
      ? await streamPdfBytes(session, maximum, signal, call)
      : await rangePdfBytes(session, maximum, signal, call, ranges);
  checkActive(signal);
  const result = (await call(
    androidHost(session) ? 'revalidate_android_source' : 'revalidate_source',
    { sourceId: session.source_id, expected: session.external_revision },
  )) as RevalidationResult;
  checkActive(signal);
  if (
    result.source_id !== session.source_id ||
    result.status !== 'match' ||
    !result.current ||
    !externalRevisionMatches(result.current, session.external_revision)
  )
    throw new PdfFailure(
      result.status === 'permission_revoked'
        ? 'permission_revoked'
        : 'source_changed',
    );
  return bytes;
}

/** Picker results are temporary leases, isolated even when the same document is already open. */
export async function pickPdfImports(
  session: ShellSession,
  maxBytes: number,
  signal: AbortSignal,
  call: NativeInvoke = invoke,
  rangeFor?: (source: Summary) => LargeTextGateway,
): Promise<Uint8Array[]> {
  if (signal.aborted) return [];
  let remaining = Math.min(maxBytes, pdfEditLimit(session));
  checkBounds(1, remaining);
  let sources: Summary[] = [];
  try {
    sources = (await call('choose_pdf_imports')) as Summary[];
    if (sources.length > 64) throw new Error('budget_exceeded');
    const inputs: Uint8Array[] = [];
    for (const source of sources) {
      checkActive(signal);
      if (
        !(await identifyPdfSource(
          call,
          source.source_id,
          source.external_revision,
        ))
      )
        throw new PdfFailure('malformed');
      const pdf = createPdfSession(
        source.descriptor,
        source.source_id,
        source.external_revision,
        'import',
      );
      const bytes = await readPdfBytes(
        pdf,
        remaining,
        signal,
        call,
        rangeFor?.(source),
      );
      inputs.push(bytes);
      remaining -= bytes.length;
    }
    return inputs;
  } catch (error) {
    if (signal.aborted || pickerCancelled(error)) return [];
    if (error instanceof PdfFailure) throw error;
    return Promise.reject(new Error(saveFailureReason(error)));
  } finally {
    await Promise.all(
      sources.map((s) =>
        release(s.source_id, androidHost(session), call).catch(() => undefined),
      ),
    );
  }
}

interface PdfReceipt {
  request_id: string;
  session_revision: number;
  byte_count: number;
  source: Summary;
}

/** Android has no atomic replacement guarantee. It always uses a fresh provider destination. */
export async function savePdf(
  session: ShellSession,
  bytes: Uint8Array,
  mode: 'save' | 'saveAs' | 'export',
  signal: AbortSignal,
  call: NativeInvoke = invoke,
): Promise<Summary | null> {
  if (signal.aborted) return null;
  if (!session.pdf_document) throw new Error('serialization_failed');
  checkBounds(bytes.byteLength, pdfEditLimit(session));
  const android = androidHost(session);
  const replace =
    mode === 'save' &&
    !android &&
    session.source.kind === 'file' &&
    session.source.capabilities.write &&
    session.source.capabilities.replace_atomically;
  if (
    replace &&
    (!session.source_id ||
      !session.external_revision ||
      session.source_state !== 'available')
  )
    throw new Error('source_changed');
  const id = createRequestId();
  const cancel = () => {
    void call('cancel_pdf_save', { requestId: id }).catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  const revision = session.revision;
  try {
    const result = (await call('save_pdf', {
      request: {
        request_id: id,
        session_revision: revision,
        replace: replace
          ? [session.source_id, session.external_revision]
          : null,
        export: mode === 'export',
        bytes_base64: encodePdfBytes(bytes),
      },
    })) as PdfReceipt | null;
    if (result === null) return null;
    const { source } = result;
    const independent =
      source?.source_id && source.source_id !== session.source_id;
    const valid =
      result.request_id === id &&
      result.session_revision === revision &&
      result.byte_count === bytes.length &&
      source?.source_id &&
      (replace ? source.source_id === session.source_id : independent) &&
      source.descriptor?.kind === (android ? 'document_uri' : 'file') &&
      source.descriptor.capabilities?.read &&
      source.external_revision?.identity &&
      (source.external_revision.byte_length === bytes.length ||
        (android && source.external_revision.byte_length === null));
    if (
      independent &&
      !replace &&
      result.request_id === id &&
      (mode === 'export' || !valid)
    ) {
      await release(source.source_id, android, call);
    }
    if (!valid) throw new Error('invalid_receipt');
    return source;
  } catch (error) {
    if (pickerCancelled(error)) return null;
    const category = (error as { category?: string } | null)?.category;
    if (category === 'partial_write_prevented')
      return Promise.reject(new Error('write_verification_failed'));
    if (category === 'stale_session')
      return Promise.reject(new Error('source_changed'));
    return Promise.reject(new Error(saveFailureReason(error)));
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
