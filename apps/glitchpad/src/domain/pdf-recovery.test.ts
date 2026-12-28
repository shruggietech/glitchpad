import { act, renderHook, waitFor } from '@testing-library/react';
import { useRecovery } from './use-recovery';
import type { RecoveryGateway } from './recovery-gateway';
import type { ShellSession } from './contracts';
import { vi } from 'vitest';
import { it, expect } from 'vitest';
import { initialHistory, currentPdf, pageIds } from './pdf-edits';
import { encodePdfRecovery, restorePdf } from './pdf-recovery';
import { createPdfSourceLease } from './pdf-source-gateway';

const bytes = new TextEncoder().encode('%PDF-1.7\n' + 'a'.repeat(50000));
const history = initialHistory(bytes, pageIds('base', 2), 'b'.repeat(64));
const content = encodePdfRecovery({ ...history, committed: null });
const restore = (value: string) => restorePdf(value, 'id', 4, 100);
it('restores isolated dirty edits without source grants or shared buffers', async () => {
  const session = restore(content);
  expect(session.source_id).toBeFalsy();
  expect(session.source.capabilities.write).toBe(false);
  expect(session.dirty).toBe(true);
  expect(session.integrity).toBe('recovery_only');
  expect(currentPdf(session.pdf_edits!).pages).toEqual(['base-0', 'base-1']);
  const lease = await createPdfSourceLease(session);
  const read = () => lease.read(0, bytes.length, new AbortController().signal);
  (await read()).fill(0);
  expect(Array.from(await read())).toEqual(Array.from(bytes));
  await lease.close();
  await expect(read()).rejects.toThrow('cancelled');
});
it('rejects unsupported, damaged and ambiguous projections', () => {
  for (const change of [
    { version: 2 },
    { pages: ['x', 'x'] },
    { pages: [] },
    { bytes: '====' },
    { bytes: btoa('unrelated') },
    { baseDigest: '' },
  ])
    expect(() =>
      restore(JSON.stringify({ ...JSON.parse(content), ...change })),
    ).toThrow();
});

it('restores the committed private record after a suspended session is lost, then cleans only that record', async () => {
  const dirty = restore(content);
  const persist = vi
    .fn<RecoveryGateway['persist']>()
    .mockImplementation((record) =>
      Promise.resolve({
        record_id: record.record_id,
        display_hint: record.display_hint,
        status: 'available',
        committed_bytes: record.content.length,
        updated_unix_ms: record.updated_unix_ms,
        expires_unix_ms: record.updated_unix_ms + 100,
      }),
    );
  const remove = vi.fn().mockResolvedValue(true);
  const gateway: RecoveryGateway = {
    inventory: vi.fn().mockResolvedValue([]),
    load: vi.fn(),
    persist,
    remove,
  };
  const first = renderHook(() => useRecovery([dirty], gateway));
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'));
    await first.result.current.flush();
  });
  const draft = persist.mock.calls[0][0];
  expect(draft).toMatchObject({ pdf: true, display_hint: 'Recovered.pdf' });
  expect(draft.content).toEqual(content);
  first.unmount();
  expect(remove).not.toHaveBeenCalled();
  const entry = {
    record_id: draft.record_id,
    display_hint: draft.display_hint,
    status: 'available' as const,
    committed_bytes: draft.content.length,
    updated_unix_ms: 100,
    expires_unix_ms: 200,
  };
  gateway.inventory = vi.fn().mockResolvedValue([entry]);
  gateway.load = vi.fn().mockResolvedValue({ ...draft, schema_version: 2 });
  const fresh = renderHook(
    (sessions: ShellSession[]) => useRecovery(sessions, gateway),
    { initialProps: [] as ShellSession[] },
  );
  await waitFor(() => expect(fresh.result.current.candidates).toEqual([entry]));
  let recovered: ShellSession | undefined;
  await act(async () => {
    recovered = (await fresh.result.current.accept(entry)).restoredPdf;
  });
  expect(recovered?.dirty).toBe(true);
  expect(recovered?.source_id).toBeNull();
  fresh.rerender([recovered!]);
  expect(remove).not.toHaveBeenCalled();
  fresh.rerender([]);
  await waitFor(() => expect(remove).toHaveBeenCalledWith(entry.record_id));
  expect(remove).toHaveBeenCalledTimes(1);
});
