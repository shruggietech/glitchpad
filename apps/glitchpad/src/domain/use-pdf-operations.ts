import { useEffect, useRef, useState, type Dispatch } from 'react';
import {
  saveFailureMessage,
  saveFailureReason,
} from './android-authoring-gateway';
import type { DesktopSourceSummary, ShellSession } from './contracts';
import { PdfFailure } from './pdf-contract';
import type { PdfOrganizerAction, PdfOrganizerBinding } from './pdf-edits';
import { runPdfAction, sessionPages } from './pdf-operations';
import { PdfWriterError } from './pdf-writer';
import { canSaveInPlace } from './recovery';
import type { TabAction, TabState } from './tabs';

interface Options {
  state: TabState;
  dispatch: Dispatch<TabAction>;
  flush: () => Promise<void>;
  status: (text: string) => void;
  track: (source: DesktopSourceSummary, release: boolean) => void;
}
function explain(error: unknown) {
  if (error instanceof PdfWriterError) return error.message;
  const reason = saveFailureReason(error);
  if (
    reason === 'budget_exceeded' ||
    (error instanceof PdfFailure && error.code === 'source_limit')
  )
    return 'The selected PDFs exceed the editing limit (16 MiB on desktop, 8 MiB on Android).';
  if (error instanceof PdfFailure && error.code === 'malformed')
    return 'Choose valid PDF files. No pages were changed.';
  if (error instanceof PdfFailure && reason === 'write_failed')
    return 'Could not read the selected pages. Check access and try again.';
  if (reason === 'write_verification_failed' || reason === 'invalid_receipt')
    return 'The destination may be incomplete. Verify it before retrying. Your edits remain open.';
  return saveFailureMessage(reason);
}

export function usePdfOperations({
  state,
  dispatch,
  flush,
  status,
  track,
}: Options) {
  const live = useRef(state);
  live.current = state;
  const pending = useRef(new Map<string, AbortController>());
  const [messages, setMessages] = useState(new Map<string, string>());
  const [, refresh] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const operations = pending.current;
    return () => {
      mounted.current = false;
      for (const task of operations.values()) task.abort();
    };
  }, []);
  useEffect(() => {
    const ids = new Set(state.sessions.map((s) => s.id));
    for (const [id, task] of pending.current) if (!ids.has(id)) task.abort();
    if ([...messages.keys()].some((id) => !ids.has(id)))
      setMessages(new Map([...messages].filter(([id]) => ids.has(id))));
  }, [state.sessions, messages]);

  const invoke = async (
    session: ShellSession,
    action: PdfOrganizerAction,
    closing = false,
  ) => {
    const { id, revision } = session;
    const previous = pending.current.get(id);
    if (action.op === 'cancel') {
      previous?.abort();
      return;
    }
    const current = () =>
      mounted.current &&
      live.current.sessions.some((s) => s.id === id && s.revision === revision);
    if (previous || !current() || (!closing && live.current.pendingTransition))
      return;
    const save = action.op === 'save' || action.op === 'saveAs';
    const writing = save || action.op === 'exportPages';
    const abort = new AbortController();
    pending.current.set(id, abort);
    function report(message: string) {
      if (!mounted.current) return;
      setMessages((values) => new Map(values).set(id, message));
      if (live.current.activeId === id) status(message);
    }
    if (writing) dispatch({ type: 'destination_save_started', id, revision });
    report(
      save
        ? 'Waiting for a verified save.'
        : action.op === 'field'
          ? 'Verifying field…'
          : action.op === 'mark'
            ? 'Verifying markup…'
            : 'Preparing pages.',
    );
    let committed = false;
    try {
      if (writing && session.dirty) await flush().catch(() => undefined);
      if (!current()) return;
      const change = await runPdfAction(session, action, abort.signal);
      if (!change) {
        report('Cancelled. No changes were applied.');
        return;
      }
      if ('exported' in change) {
        report('Selected pages exported.');
        return;
      }
      if (change.receipt && change.receipt.source_id !== session.source_id)
        track(change.receipt, !current());
      if (!current() || (!change.receipt && abort.signal.aborted)) return;
      dispatch({
        type: 'pdf_revision',
        id,
        expectedRevision: revision,
        ...change,
      });
      committed = Boolean(change.receipt);
      report(
        committed
          ? 'PDF saved and verified.'
          : change.history.evicted
            ? 'Pages updated. Oldest undo steps were removed to stay within memory limits.'
            : action.op === 'field'
              ? 'Field updated.'
              : action.op === 'mark'
                ? 'Markup updated.'
                : 'Pages updated.',
      );
    } catch (error) {
      if (!current()) return;
      if (
        (error instanceof DOMException && error.name === 'AbortError') ||
        (error instanceof PdfFailure && error.code === 'cancelled')
      ) {
        report('Cancelled. No changes were applied.');
        return;
      }
      if (
        action.op === 'save' &&
        ['source_changed', 'permission_revoked', 'source_not_found'].includes(
          saveFailureReason(error),
        )
      )
        dispatch({ type: 'pdf_conflict', id, expectedRevision: revision });
      report(explain(error));
    } finally {
      pending.current.delete(id);
      if (mounted.current) {
        if (writing) dispatch({ type: 'destination_save_finished', id });
        if (closing && !committed)
          dispatch({ type: 'resolve_transition', decision: 'cancel' });
        refresh((n) => n + 1);
      }
    }
  };

  function binding(
    session: ShellSession | null,
  ): PdfOrganizerBinding | undefined {
    if (!session?.pdf_document) return undefined;
    const history = session.pdf_edits;
    const pages = sessionPages(session);
    if (!pages.length) return undefined;
    return {
      pages,
      canSave: !!history && canSaveInPlace(session),
      canSaveAs: !!history,
      canUndo: !!history?.cursor,
      canRedo: !!history && history.cursor + 1 < history.nodes.length,
      busy: pending.current.has(session.id),
      message: messages.get(session.id),
      invoke: (action) => {
        void invoke(session, action);
      },
    };
  }
  return { invoke, binding, busy: (id: string) => pending.current.has(id) };
}
