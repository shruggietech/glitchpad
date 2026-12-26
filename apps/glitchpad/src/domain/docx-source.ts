import { invoke } from '@tauri-apps/api/core';
import DocxWorker from './docx-worker.ts?worker';
import {
  externalRevisionMatches,
  noRendererCapabilities,
  type ExternalRevision,
  type RevalidationResult,
  type ShellSession,
  type SourceDescriptor,
} from './contracts';
import {
  OFFICE_LIMITS,
  OfficeError,
  requireOffice,
  MiB,
  omit,
  type OfficeFailure,
} from './docx-contract';
import { PdfFailure } from './pdf-contract';
import { createDocumentSourceLease } from './pdf-source-gateway';
import { createRequestId } from './request-id';
import type { OfficeDocument } from './docx-conversion';

import { MAX_IMAGE_PNG_BYTES } from './image-contract';

// Preserve the shared range transport's failure classes at the reader boundary.
export function officeFailureReason(error: unknown): OfficeFailure {
  if (error instanceof RangeError) return 'limit';
  if (error instanceof OfficeError) return error.reason;
  if (error instanceof PdfFailure) {
    if (error.code === 'source_changed') return 'changed';
    if (error.code === 'source_limit') return 'limit';
    if (error.code !== 'malformed') return 'unavailable';
  }
  return 'invalid';
}

export const isWordSource = (source: SourceDescriptor) =>
  /\.docx$/iu.test(source.display_name) ||
  source.claimed_media_type ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function createDocxSession(
  source: SourceDescriptor,
  sourceId: string,
  revision: ExternalRevision,
  prefix: string,
): ShellSession {
  return {
    id: prefix + '-' + sourceId,
    source,
    source_id: sourceId,
    external_revision: revision,
    renderer: {
      id: 'docx',
      label: 'Word document',
      capabilities: {
        ...noRendererCapabilities(),
        view: true,
        search: true,
        copy: true,
        navigate: true,
        inspect_metadata: true,
      },
    },
    lifecycle: 'background',
    source_state: 'available',
    saved_revision: 1,
    revision: 1,
    dirty: false,
    content: '',
    text_document: null,
  };
}

export async function convertInWorker(
  bytes: Uint8Array,
  platform: 'desktop' | 'android',
  signal: AbortSignal,
): Promise<OfficeDocument> {
  requireOffice(!signal.aborted, 'unavailable');
  // Vite serves native modules in development and emits a classic IIFE for Chromium 69.
  const worker = new DocxWorker({ name: 'glitchpad-docx' });
  let timer: number | undefined;
  let cancel: () => void = () => {};
  try {
    return await new Promise<OfficeDocument>((resolve, reject) => {
      cancel = () => reject(new OfficeError('unavailable'));
      signal.addEventListener('abort', cancel, { once: true });
      timer = window.setTimeout(() => reject(new OfficeError('limit')), 30000);
      worker.onerror = cancel;
      worker.onmessageerror = cancel;
      worker.onmessage = ({
        data,
      }: MessageEvent<
        { document: OfficeDocument } | { failure: OfficeFailure }
      >) =>
        'document' in data
          ? resolve(data.document)
          : reject(new OfficeError(data.failure));
      worker.postMessage({ bytes, platform }, [bytes.buffer]);
    });
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    worker.terminate();
  }
}

export interface OpenOfficeDocument extends Omit<OfficeDocument, 'media'> {
  images: (string | null)[];
  dispose: () => void;
}

async function renderPicture(
  session: ShellSession,
  bytes: ArrayBuffer,
  remaining: number,
  signal: AbortSignal,
) {
  const requestId = createRequestId();
  const sourceId = session.source_id;
  const cancel = () => {
    void invoke('cancel_image_render', { sourceId, requestId }).catch(
      () => undefined,
    );
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const reply = await invoke<ArrayBuffer | number[]>('render_office_image', {
      sourceId,
      requestId,
      expectedRevision: session.external_revision,
      remaining,
      bytes: Array.from(new Uint8Array(bytes)),
    });
    const png = Array.isArray(reply) ? Uint8Array.from(reply).buffer : reply;
    requireOffice(
      png.byteLength >= 24 && png.byteLength <= MAX_IMAGE_PNG_BYTES,
    );
    const v = new DataView(png);
    requireOffice(v.getUint32(0) === 0x89504e47);
    const pixels = v.getUint32(16) * v.getUint32(20) * 4;
    requireOffice(pixels > 0 && pixels <= remaining, 'limit');
    return { png, pixels };
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export async function openDocx(
  session: ShellSession,
  signal: AbortSignal,
): Promise<OpenOfficeDocument> {
  const max = OFFICE_LIMITS.input;
  requireOffice((session.source.byte_length ?? 0) <= max, 'limit');
  const lease = await createDocumentSourceLease(session, undefined, undefined, {
    signal,
    onProgress: (n) => requireOffice(n <= max, 'limit'),
  });
  let snapshot: Uint8Array;
  try {
    requireOffice(lease.length <= max, 'limit');
    snapshot = new Uint8Array(lease.length);
    for (let offset = 0; offset < lease.length; offset += 256 * 1024) {
      requireOffice(!signal.aborted, 'unavailable');
      snapshot.set(
        await lease.read(
          offset,
          Math.min(256 * 1024, lease.length - offset),
          signal,
        ),
        offset,
      );
    }
  } finally {
    await lease.close();
  }
  requireOffice(!signal.aborted, 'unavailable');
  const { tree, media, report } = await convertInWorker(
    snapshot,
    lease.platform,
    signal,
  );
  const images: (string | null)[] = [];
  const dispose = () => {
    for (const url of images) if (url) URL.revokeObjectURL(url);
    images.length = 0;
  };
  try {
    let remaining = (lease.platform === 'android' ? 32 : 64) * MiB;
    for (const bytes of media) {
      requireOffice(!signal.aborted, 'unavailable');
      try {
        requireOffice(remaining > 0, 'limit');
        const { png, pixels } = await renderPicture(
          session,
          bytes,
          remaining,
          signal,
        );
        remaining -= pixels;
        images.push(
          URL.createObjectURL(new Blob([png], { type: 'image/png' })),
        );
      } catch {
        omit(report, 'Image unavailable or over budget');
        images.push(null);
      }
    }
    requireOffice(!signal.aborted, 'unavailable');
    const result = await invoke<RevalidationResult>(
      lease.platform === 'android'
        ? 'revalidate_android_source'
        : 'revalidate_source',
      { sourceId: session.source_id, expected: session.external_revision },
    );
    requireOffice(
      !signal.aborted &&
        result.status === 'match' &&
        result.source_id === session.source_id &&
        externalRevisionMatches(result.current, session.external_revision),
      'changed',
    );
    return { tree, images, report, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
