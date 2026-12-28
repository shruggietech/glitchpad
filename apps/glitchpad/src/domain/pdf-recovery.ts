import {
  noSourceCapabilities,
  noRendererCapabilities,
  type ShellSession,
} from './contracts';
import { initialPdfState, PDF_LIMITS } from './pdf-contract';
import {
  encodePdfBytes,
  currentPdf,
  initialHistory,
  type PdfHistory,
} from './pdf-edits';

// The native store checks the v2 envelope and checksum before exposing this payload.
export function encodePdfRecovery(history: PdfHistory): string {
  const { id, bytes, pages } = currentPdf(history);
  return JSON.stringify({
    version: history.version,
    cursor: id,
    committed: history.committed,
    baseDigest: history.baseDigest,
    pages,
    bytes: encodePdfBytes(bytes),
  });
}

export function restorePdf(
  content: string,
  recordId: string,
  revision: number,
  updated: number,
): ShellSession {
  const value = JSON.parse(content) as Record<string, unknown>;
  const { pages, bytes, baseDigest, cursor, committed } = value;
  const validId = (id: unknown): id is string =>
    typeof id === 'string' && /^[a-z0-9-]{1,64}$/u.test(id);
  if (
    value.version !== 1 ||
    !validId(cursor) ||
    committed === cursor ||
    (committed !== null && !validId(committed)) ||
    typeof baseDigest !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(baseDigest) ||
    !Array.isArray(pages) ||
    !pages.length ||
    pages.length > PDF_LIMITS.pages ||
    !pages.every(validId) ||
    new Set(pages).size !== pages.length ||
    typeof bytes !== 'string' ||
    bytes.length > Math.ceil((16 * 1024 * 1024) / 3) * 4
  )
    throw new Error('invalid_snapshot');
  const raw = atob(bytes);
  if (raw.length > 16 * 1024 * 1024 || !raw.slice(0, 1024).includes('%PDF-'))
    throw new Error('invalid_snapshot');
  const data = new Uint8Array(raw.length);
  for (let i = 0; i < data.length; i++) data[i] = raw.charCodeAt(i);
  const id = 'recovery-' + recordId;
  return {
    id,
    source: {
      identity: {
        authority: 'synthetic',
        scope: 'recovery',
        token: recordId,
        strength: 'unavailable',
      },
      display_name: 'Recovered.pdf',
      claimed_media_type: 'application/pdf',
      byte_length: data.length,
      modified_unix_ms: updated,
      kind: 'memory',
      capabilities: { ...noSourceCapabilities(), read: true },
    },
    source_id: null,
    external_revision: null,
    renderer: {
      id: 'pdf',
      label: 'Recovered PDF',
      capabilities: noRendererCapabilities(),
    },
    lifecycle: 'background',
    integrity: 'recovery_only',
    source_state: 'available',
    dirty: true,
    revision,
    content: '',
    recovery_coverage: 'current',
    pdf_document: initialPdfState(id),
    pdf_edits: {
      ...initialHistory(data, pages, baseDigest),
      committed,
      nodes: [{ id: cursor, bytes: data, pages }],
    },
  };
}
