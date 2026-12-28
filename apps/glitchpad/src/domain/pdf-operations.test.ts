import { act, renderHook } from '@testing-library/react';
import { useReducer } from 'react';
import { usePdfOperations } from './use-pdf-operations';
import { beforeEach, expect, it, vi } from 'vitest';
import { createTabState, tabReducer } from './tabs';
import { noSourceCapabilities, type ShellSession } from './contracts';
import { createPdfSession } from './pdf-source-gateway';
import { currentPdf } from './pdf-edits';
import { runPdfAction, sessionPages } from './pdf-operations';
import { savePdf, pickPdfImports } from './pdf-save';
import { writePdfPages } from './pdf-writer';

vi.mock('./pdf-save', () => ({
  pdfSaveLimit: 16 * 1024 * 1024,
  pdfEditLimit: () => 8 * 1024 * 1024,
  readPdfBytes: () => Promise.resolve(new Uint8Array([1, 2, 3])),
  pickPdfImports: vi.fn(),
  savePdf: vi.fn(),
}));
vi.mock('./pdf-writer', () => ({
  writePdfPages: vi.fn(),
  PdfWriterError: class extends Error {},
}));

const identity = {
  authority: 'filesystem' as const,
  scope: 'local',
  token: 'file',
  strength: 'strong' as const,
};
const source = {
  source_id: 'file',
  descriptor: {
    identity,
    display_name: 'example.pdf',
    claimed_media_type: 'application/pdf',
    byte_length: 3,
    modified_unix_ms: 0,
    kind: 'file' as const,
    capabilities: {
      ...noSourceCapabilities(),
      read: true,
      write: true,
      revalidate: true,
      replace_atomically: true,
    },
  },
  external_revision: {
    identity,
    byte_length: 3,
    modified_unix_nanos: null,
    change_token: null,
  },
};
function start() {
  const session = createPdfSession(
    source.descriptor,
    source.source_id,
    source.external_revision,
    'desktop',
  );
  session.pdf_document!.page_count = 3;
  return createTabState([session]);
}
const run = (s: ShellSession, action: Parameters<typeof runPdfAction>[1]) =>
  runPdfAction(s, action, new AbortController().signal);
const edit = async () => {
  const state = start(),
    session = state.sessions[0];
  const change = await run(session, {
    op: 'arrange',
    pages: sessionPages(session).reverse(),
  });
  if (!change || !('history' in change)) throw new Error('missing result');
  return tabReducer(state, {
    type: 'pdf_revision',
    id: session.id,
    expectedRevision: 1,
    ...change,
  });
};
beforeEach(() => {
  vi.mocked(writePdfPages).mockResolvedValue({
    bytes: new Uint8Array([3, 2, 1]),
    sourceCount: 3,
    pageCount: 3,
    importedCounts: [],
  });
  vi.mocked(savePdf).mockResolvedValue(source);
});
it('saves only the matching revision, supports undo across Save As and closes on a verified save', async () => {
  const state = await edit(),
    session = state.sessions[0];
  expect(session.dirty).toBe(true);
  vi.mocked(savePdf).mockResolvedValueOnce({ ...source, source_id: 'new' });
  const saved = await run(session, { op: 'saveAs' });
  if (!saved || !('history' in saved)) throw new Error('missing receipt');
  const complete = {
    type: 'pdf_revision' as const,
    id: session.id,
    expectedRevision: 2,
    ...saved,
  };
  expect(tabReducer(state, complete)).toBe(state);
  const pending = tabReducer(state, {
    type: 'destination_save_started',
    id: session.id,
    revision: 2,
  });
  const clean = tabReducer(pending, complete);
  expect(clean.sessions[0]).toMatchObject({ dirty: false, source_id: 'new' });
  expect(tabReducer(clean, complete)).toBe(clean);
  const undo = await run(clean.sessions[0], { op: 'undo' });
  if (!undo || !('history' in undo)) throw new Error('missing undo');
  const dirty = tabReducer(clean, {
    type: 'pdf_revision',
    id: session.id,
    expectedRevision: 3,
    ...undo,
  });
  expect(dirty.sessions[0].dirty).toBe(true);
  const close = tabReducer(state, { type: 'close', id: session.id });
  const saving = tabReducer(close, {
    type: 'resolve_transition',
    decision: 'save_as',
  });
  expect(
    tabReducer(
      tabReducer(saving, {
        type: 'destination_save_started',
        id: session.id,
        revision: 2,
      }),
      complete,
    ).sessions,
  ).toHaveLength(0);
});
it('preserves active history on export, cancellation and failed write', async () => {
  const session = (await edit()).sessions[0],
    snapshot = session.pdf_edits!;
  vi.mocked(writePdfPages).mockResolvedValueOnce({
    bytes: new Uint8Array([3]),
    sourceCount: 3,
    pageCount: 1,
    importedCounts: [],
  });
  expect(
    await run(session, {
      op: 'exportPages',
      pages: [sessionPages(session)[0]],
    }),
  ).toEqual({ exported: true });
  vi.mocked(savePdf)
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error('permission_revoked'));
  expect(await run(session, { op: 'save' })).toBeNull();
  await expect(run(session, { op: 'save' })).rejects.toThrow(
    'permission_revoked',
  );
  expect(session.pdf_edits).toBe(snapshot);
  expect(session.dirty).toBe(true);
});
it('gives duplicate imports fresh IDs and rejects inconsistent output', async () => {
  const session = start().sessions[0],
    ids = sessionPages(session);
  vi.mocked(pickPdfImports).mockResolvedValue([
    new Uint8Array([4]),
    new Uint8Array([4]),
  ]);
  vi.mocked(writePdfPages).mockResolvedValueOnce({
    bytes: new Uint8Array([1, 4, 4, 2, 3]),
    sourceCount: 3,
    pageCount: 5,
    importedCounts: [1, 1],
  });
  const merged = await run(session, { op: 'insert', before: ids[1] });
  if (!merged || !('history' in merged)) throw new Error('missing merge');
  const pages = currentPdf(merged.history).pages;
  expect(new Set(pages).size).toBe(5);
  expect(pages.slice(3)).toEqual(ids.slice(1));
  await expect(
    run(session, { op: 'arrange', pages: ids.slice(1) }),
  ).rejects.toThrow();
});

it('keeps a conflicted close open, then clears it only on a confirmed independent receipt', async () => {
  const initial = await edit();
  const status = vi.fn(),
    track = vi.fn(),
    flush = vi.fn().mockResolvedValue(undefined);
  const { result } = renderHook(() => {
    const [state, dispatch] = useReducer(tabReducer, initial);
    const operations = usePdfOperations({
      state,
      dispatch,
      status,
      track,
      flush,
    });
    return { state, dispatch, operations };
  });
  const close = async (mode: 'save' | 'saveAs') => {
    const session = result.current.state.sessions[0];
    act(() => result.current.dispatch({ type: 'close', id: session.id }));
    await act(async () => {
      result.current.dispatch({
        type: 'resolve_transition',
        decision: mode === 'save' ? 'save' : 'save_as',
      });
      await result.current.operations.invoke(session, { op: mode }, true);
    });
  };
  vi.mocked(savePdf).mockRejectedValueOnce(new Error('source_changed'));
  await close('save');
  const conflicted = result.current.state.sessions[0];
  expect(conflicted).toMatchObject({ integrity: 'conflicted', dirty: true });
  expect(result.current.operations.binding(conflicted)).toMatchObject({
    canSave: false,
    canSaveAs: true,
  });
  expect(result.current.state.pendingTransition).toBeNull();
  vi.mocked(savePdf).mockResolvedValueOnce(null);
  await close('saveAs');
  expect(result.current.state.sessions).toHaveLength(1);
  expect(result.current.state.pendingTransition).toBeNull();
  const replacement = { ...source, source_id: 'copy' };
  vi.mocked(savePdf).mockResolvedValueOnce(replacement);
  await close('saveAs');
  expect(track).toHaveBeenCalledWith(replacement, false);
  expect(result.current.state.sessions).toHaveLength(0);
  expect(flush).toHaveBeenCalledTimes(3);
});
