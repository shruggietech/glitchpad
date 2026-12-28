import type { DesktopSourceSummary, ShellSession } from './contracts';
import {
  appendSnapshot,
  commitPdf,
  currentPdf,
  initialHistory,
  moveCursor,
  pageIds,
  pdfIndexes,
  type PdfHistory,
  type PdfOrganizerAction,
} from './pdf-edits';
import {
  pdfEditLimit,
  pdfSaveLimit,
  pickPdfImports,
  readPdfBytes,
  savePdf,
} from './pdf-save';
import { writePdfPages, type PdfPageCommand } from './pdf-writer';
import { createRequestId } from './request-id';
import { canSaveInPlace } from './recovery';

export function sessionPages(session: ShellSession): string[] {
  if (session.pdf_edits) return [...currentPdf(session.pdf_edits).pages];
  const count = session.pdf_document?.page_count;
  return count ? pageIds('base', count) : [];
}

export interface PdfChange {
  history: PdfHistory;
  receipt?: DesktopSourceSummary;
}

async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice());
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

export async function runPdfAction(
  session: ShellSession,
  action: PdfOrganizerAction,
  signal: AbortSignal,
): Promise<PdfChange | { exported: true } | null> {
  const existing = session.pdf_edits;
  if (!session.pdf_document || signal.aborted || action.op === 'cancel')
    return null;
  if (action.op === 'undo' || action.op === 'redo')
    return existing ? { history: moveCursor(existing, action.op) } : null;
  if (action.op === 'save' || action.op === 'saveAs') {
    if (!existing || (action.op === 'save' && !canSaveInPlace(session)))
      return null;
    const { bytes } = currentPdf(existing);
    const hash = await digest(bytes);
    const receipt = await savePdf(session, bytes, action.op, signal);
    return receipt ? { history: commitPdf(existing, hash), receipt } : null;
  }
  const ids = sessionPages(session);
  if (!ids.length) return null;
  const limit = pdfEditLimit(session);
  const source = existing
    ? currentPdf(existing).bytes
    : await readPdfBytes(session, limit, signal);
  let command: PdfPageCommand;
  if (action.op === 'insert') {
    const before =
      action.before === null ? ids.length : pdfIndexes(ids, [action.before])[0];
    const imports = await pickPdfImports(
      session,
      limit - source.length,
      signal,
    );
    if (!imports.length) return null;
    command = { op: 'insert', before, imports };
  } else if ('pages' in action) {
    command = {
      op: action.op === 'arrange' ? 'arrange' : 'export',
      pages: pdfIndexes(ids, action.pages),
    };
  } else return null;
  const android = limit < pdfSaveLimit;
  const result = await writePdfPages({ source, command, android, signal });
  if (signal.aborted) return null;
  if (result.sourceCount !== ids.length) throw new Error('source_changed');
  if (command.op === 'export') {
    if (result.pageCount !== command.pages.length)
      throw new Error('serialization_failed');
    return (await savePdf(session, result.bytes, 'export', signal))
      ? { exported: true }
      : null;
  }
  let pages: string[];
  if (command.op === 'insert') {
    const inserted = result.importedCounts.flatMap((count) =>
      pageIds(createRequestId(), count),
    );
    pages = [
      ...ids.slice(0, command.before),
      ...inserted,
      ...ids.slice(command.before),
    ];
  } else pages = command.pages.map((index) => ids[index]);
  if (result.pageCount !== pages.length)
    throw new Error('serialization_failed');
  const history = existing ?? initialHistory(source, ids, await digest(source));
  return { history: appendSnapshot(history, result.bytes, pages, android) };
}
