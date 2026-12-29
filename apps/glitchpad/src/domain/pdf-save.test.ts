import { describe, expect, it, vi } from 'vitest';
import { noSourceCapabilities, type ShellSession } from './contracts';
import { createPdfSession } from './pdf-source-gateway';
import {
  pickPdfImports,
  readPdfBytes,
  savePdf,
  pdfEditLimit,
} from './pdf-save';

const bytes = new TextEncoder().encode('%PDF-1.7');
const identity = {
  authority: 'synthetic' as const,
  scope: 'fixture',
  token: 'abc',
  strength: 'strong' as const,
};
const source = (id = 'original', android = false) => ({
  source_id: id,
  external_revision: {
    identity,
    byte_length: bytes.length,
    modified_unix_nanos: null,
    change_token: 'revision-1',
  },
  descriptor: {
    identity,
    byte_length: bytes.length,
    display_name: 'original.pdf',
    modified_unix_ms: null,
    claimed_media_type: 'application/pdf',
    kind: android ? ('document_uri' as const) : ('file' as const),
    capabilities: {
      ...noSourceCapabilities(),
      read: true,
      seek: true,
      write: !android,
      replace_atomically: !android,
    },
  },
});
function session(android = false): ShellSession {
  const s = source('original', android);
  return {
    ...createPdfSession(s.descriptor, s.source_id, s.external_revision, 'pdf'),
    dirty: true,
    revision: 3,
  };
}
const signal = new AbortController().signal;
type Args = {
  request: {
    request_id: string;
    session_revision: number;
    bytes_base64: string;
  };
};
function receipt({ request }: Args, id: string, android = false) {
  return {
    request_id: request.request_id,
    session_revision: request.session_revision,
    byte_count: bytes.length,
    source: source(id, android),
  };
}
describe('PDF host authority', () => {
  it('replaces only the bound writable desktop revision and validates the receipt', async () => {
    const pdf = session();
    const call = vi
      .fn()
      .mockImplementation((_cmd: string, args: Args) =>
        receipt(args, 'original'),
      );
    expect(await savePdf(pdf, bytes, 'save', signal, call)).toEqual(source());
    expect(call).toHaveBeenCalledWith('save_pdf', {
      request: expect.objectContaining({
        replace: ['original', pdf.external_revision],
        session_revision: 3,
        bytes_base64: btoa('%PDF-1.7'),
        export: false,
      }) as object,
    });
    expect(pdf.dirty).toBe(true);
    call.mockImplementation((_cmd: string, args: Args) => ({
      ...receipt(args, 'original'),
      session_revision: 2,
    }));
    await expect(savePdf(pdf, bytes, 'save', signal, call)).rejects.toThrow(
      'invalid_receipt',
    );
    pdf.source_state = 'changed';
    await expect(savePdf(pdf, bytes, 'save', signal, call)).rejects.toThrow(
      'source_changed',
    );
    expect(call).toHaveBeenCalledTimes(2);
  });
  it('recovers to an independent destination, also after external changes', async () => {
    const pdf = session();
    pdf.source_state = 'changed';
    const call = vi
      .fn()
      .mockImplementation((_cmd: string, args: Args) => receipt(args, 'copy'));
    expect(await savePdf(pdf, bytes, 'saveAs', signal, call)).toEqual(
      source('copy'),
    );
    pdf.source.kind = 'memory';
    pdf.source_id = null;
    pdf.external_revision = null;
    expect(await savePdf(pdf, bytes, 'saveAs', signal, call)).toEqual(
      source('copy'),
    );
    expect(call).toHaveBeenCalledWith('save_pdf', {
      request: expect.objectContaining({
        replace: null,
        export: false,
      }) as object,
    });
  });
  it('requires a new Android document and closes export without rebinding', async () => {
    const pdf = session(true);
    const call = vi
      .fn()
      .mockImplementation((cmd: string, args: Args) =>
        cmd === 'save_pdf' ? receipt(args, 'copy', true) : undefined,
      );
    expect(await savePdf(pdf, bytes, 'save', signal, call)).toEqual(
      source('copy', true),
    );
    expect(call).toHaveBeenCalledWith('save_pdf', {
      request: expect.objectContaining({
        replace: null,
        export: false,
      }) as object,
    });
    expect(await savePdf(pdf, bytes, 'export', signal, call)).toEqual(
      source('copy', true),
    );
    expect(call).toHaveBeenCalledWith('close_android_source', {
      sourceId: 'copy',
    });
    expect(pdf.source_id).toBe('original');
    expect(pdf.dirty).toBe(true);
  });
  it.each([
    'destination_conflict',
    'permission_revoked',
    'source_changed',
    'write_verification_failed',
  ])('propagates only the bounded %s failure', async (reason) => {
    const pdf = session(true);
    const call = vi.fn().mockRejectedValue({
      context: { reason },
      message: 'content://PRIVATE-URI',
    });
    await expect(savePdf(pdf, bytes, 'saveAs', signal, call)).rejects.toEqual(
      new Error(reason),
    );
    expect(pdf.dirty).toBe(true);
  });
  it('refuses oversized payloads and handles picker cancellation and abort without a receipt', async () => {
    const pdf = session(true);
    const call = vi
      .fn()
      .mockRejectedValue({ context: { reason: 'picker_cancelled' } });
    await expect(
      savePdf(pdf, new Uint8Array(pdfEditLimit(pdf) + 1), 'save', signal, call),
    ).rejects.toThrow('budget_exceeded');
    expect(call).not.toHaveBeenCalled();
    expect(await savePdf(pdf, bytes, 'save', signal, call)).toBeNull();
    const cancel = new AbortController();
    cancel.abort();
    expect(await savePdf(pdf, bytes, 'save', cancel.signal, call)).toBeNull();
    expect(call).toHaveBeenCalledTimes(1);
  });
  it('reconciles a verified commit even after cancellation is requested', async () => {
    const cancel = new AbortController();
    const call = vi.fn().mockImplementation((cmd: string, args: Args) => {
      if (cmd === 'save_pdf') {
        cancel.abort();
        return receipt(args, 'copy');
      }
      return Promise.resolve();
    });
    expect(
      await savePdf(session(), bytes, 'saveAs', cancel.signal, call),
    ).toEqual(source('copy'));
    expect(call).toHaveBeenCalledWith('cancel_pdf_save', {
      requestId: expect.any(String) as string,
    });
  });
  it('retains native ordering and releases every temporary lease after a later failure', async () => {
    const call = vi
      .fn()
      .mockImplementation((cmd: string, args: { sourceId: string }) => {
        if (cmd === 'choose_pdf_imports') return [source('B'), source('A')];
        if (cmd === 'revalidate_source')
          return {
            source_id: args.sourceId,
            status: 'match',
            current: source().external_revision,
          };
        if (cmd === 'identify_pdf_source') return args.sourceId === 'B';
      });
    await expect(
      pickPdfImports(session(), bytes.length * 2, signal, call, () => ({
        read: () =>
          Promise.resolve({
            source_id: 'B',
            offset: 0,
            end_of_source: true,
            bytes,
          }),
      })),
    ).rejects.toThrow('malformed');
    for (const sourceId of ['A', 'B'])
      expect(call).toHaveBeenCalledWith('close_desktop_source', { sourceId });
  });
  it('uses a separate bounded stream for a non-seekable Android PDF without displacing the reader cache', async () => {
    const pdf = session(true);
    pdf.source.byte_length = null;
    pdf.source.capabilities.seek = false;
    const call = vi.fn().mockImplementation((cmd: string) => {
      if (cmd === 'open_android_stream')
        return {
          stream_id: 'stream',
          source_id: 'original',
          external_revision: pdf.external_revision,
        };
      if (cmd === 'read_android_stream')
        return {
          source_id: 'original',
          offset: 0,
          bytes: [...bytes],
          end_of_source: true,
        };
      if (cmd === 'revalidate_android_source')
        return {
          source_id: 'original',
          status: 'match',
          current: pdf.external_revision,
        };
    });
    expect([...(await readPdfBytes(pdf, bytes.length, signal, call))]).toEqual([
      ...bytes,
    ]);
    expect(call).toHaveBeenCalledWith('open_android_stream', {
      sourceId: 'original',
      offset: 0,
      totalBudget: bytes.length + 1,
    });
    expect(call).toHaveBeenCalledWith('close_android_stream', {
      streamId: 'stream',
    });
    await expect(
      readPdfBytes(pdf, bytes.length - 1, signal, call),
    ).rejects.toThrow('budget_exceeded');
  });
  it('rejects stale or over-budget source snapshots', async () => {
    const call = vi
      .fn()
      .mockResolvedValue({ source_id: 'original', status: 'changed' });
    await expect(
      readPdfBytes(session(), bytes.length - 1, signal, call),
    ).rejects.toThrow('budget_exceeded');
    expect(call).not.toHaveBeenCalled();
    await expect(
      readPdfBytes(session(), bytes.length, signal, call),
    ).rejects.toThrow('source_changed');
  });
});

describe('temporary image picker', () => {
  for (const android of [true, false])
    it(
      'releases malformed and revoked imports on ' +
        (android ? 'Android' : 'desktop'),
      async () => {
        const { pickImage } = await import('./pdf-image');
        for (const fail of [true, false]) {
          const call = vi.fn(async (cmd: string) => {
            await Promise.resolve();
            if (cmd === 'choose_pdf_imports') return [source('image', android)];
            if (cmd === 'identify_image_source' && fail)
              throw new Error('permission_revoked');
            return null;
          });
          await expect(
            pickImage(session(android), signal, call),
          ).rejects.toThrow();
          expect(call).toHaveBeenCalledWith('choose_pdf_imports', {
            image: true,
          });
          expect(call).toHaveBeenCalledWith(
            android ? 'close_android_source' : 'close_desktop_source',
            { sourceId: 'image' },
          );
        }
      },
    );
});
