import { it, expect, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { restorePdf, encodePdfRecovery } from './pdf-recovery';
import { initialHistory, currentPdf } from './pdf-edits';
import { createPdfSession } from './pdf-source-gateway';
import { noSourceCapabilities, type ExternalRevision } from './contracts';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
import {
  parsePdfPrintRange,
  nativePdfPrintGateway,
  pdfPrintScale,
} from './pdf-print-gateway';
it('binds selected and all ranges to the current document without duplicates', () => {
  expect(parsePdfPrintRange('all', 4)).toEqual([0, 1, 2, 3]);
  expect(parsePdfPrintRange('4, 2-3, 2', 4)).toEqual([1, 2, 3]);
  for (const value of ['0', '5', '2-1', '1,', '1e2', '-1', '1-2-3'])
    expect(() => parsePdfPrintRange(value, 4)).toThrow();
  expect(() => parsePdfPrintRange('all', 10001)).toThrow();
});

function recover() {
  const snapshot = initialHistory(
    new TextEncoder().encode('%PDF-1.7'),
    ['base-0'],
    'b'.repeat(64),
  );
  return restorePdf(
    encodePdfRecovery({ ...snapshot, committed: null }),
    'c6b65f48-4802-467c-b248-39b1c29f96aa',
    3,
    100,
  );
}
it.each(['recovered', 'revoked'])(
  'binds Android %s print operations to the snapshot without an original provider',
  async (kind) => {
    vi.stubGlobal('navigator', { userAgent: 'Android' });
    try {
      const recovered = recover();
      if (kind === 'revoked') {
        recovered.integrity = 'dirty';
        recovered.source.kind = 'document_uri';
        recovered.source_id = 'revoked';
        recovered.source_state = 'permission_revoked';
      }
      const job = nativePdfPrintGateway(recovered);
      vi.mocked(invoke).mockImplementation((command, args) => {
        if (command === 'pdf_print_available') return Promise.resolve(true);
        const { request } = args as { request: { requestId: string } };
        return Promise.resolve({
          request_id: request.requestId,
          status: 'preparing',
          pages_written: 0,
        });
      });
      expect(await job.available()).toBe(true);
      await job.begin(1);
      await job.cancel();
      for (const operation of ['begin', 'cancel']) {
        expect(invoke).toHaveBeenCalledWith('pdf_print_operation', {
          snapshot: {
            ...(operation === 'begin'
              ? { bytes_base64: btoa('%PDF-1.7') }
              : {}),
            digest: expect.stringMatching(/^[a-f0-9]{64}$/u) as unknown,
            cursor: currentPdf(recovered.pdf_edits!).id,
          },
          request: expect.objectContaining({ operation }) as unknown,
        });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
it.each([
  'afterprint',
  'glitchpad-native-print-completed',
  'recovered',
  'changed',
  'saved',
])(
  'retains the source-bound snapshot across tab disposal until %s',
  async (completion) => {
    const identity = {
      authority: 'synthetic' as const,
      scope: 'print',
      token: 'source',
      strength: 'strong' as const,
    };
    const revision: ExternalRevision = {
      identity,
      byte_length: 16,
      modified_unix_nanos: null,
      change_token: null,
    };
    const session = createPdfSession(
      {
        identity,
        display_name: 'fixture.pdf',
        claimed_media_type: 'application/pdf',
        byte_length: 16,
        modified_unix_ms: null,
        kind: 'file',
        capabilities: { ...noSourceCapabilities(), read: true, seek: true },
      },
      'source',
      revision,
      'desktop',
    );
    vi.mocked(invoke).mockResolvedValue(undefined);
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL() {
          return 'blob:pdf-print-test';
        }
        static revokeObjectURL = revoke;
      },
    );
    const detached = completion === 'recovered' ? recover() : null;
    if (completion === 'changed' || completion === 'saved') {
      session.pdf_edits = recover().pdf_edits;
      session.dirty = completion === 'changed';
      session.source_state = 'changed';
    }
    const target = detached ?? session;
    const job = nativePdfPrintGateway(target);
    await job.begin(1);
    const appended = job.append(
      0,
      { blob: new Blob(['png']), width: 612, height: 792, pixelBytes: 4 },
      new AbortController().signal,
    );
    const image = document.querySelector('.pdf-print-document img')!;
    image.dispatchEvent(new Event('load'));
    await appended;
    await job.handoff();
    job.dispose();
    expect(image.isConnected).toBe(true);
    expect(document.body.classList.contains('pdf-print-active')).toBe(true);
    expect(
      document.documentElement.classList.contains('pdf-print-active'),
    ).toBe(true);
    expect(revoke).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith(
      'request_pdf_desktop_print',
      target.pdf_edits
        ? {
            snapshot: {
              bytes_base64: btoa('%PDF-1.7'),
              digest: expect.stringMatching(/^[a-f0-9]{64}$/u) as unknown,
              cursor: currentPdf(target.pdf_edits).id,
            },
          }
        : {
            sourceId: 'source',
            expectedRevision: revision,
          },
    );
    window.dispatchEvent(
      new Event(target.pdf_edits ? 'afterprint' : completion),
    );
    expect(image.isConnected).toBe(false);
    expect(document.body.classList.contains('pdf-print-active')).toBe(false);
    expect(
      document.documentElement.classList.contains('pdf-print-active'),
    ).toBe(false);
    expect(revoke).toHaveBeenCalledWith('blob:pdf-print-test');
    const next = nativePdfPrintGateway(session);
    await next.begin(1);
    await next.cancel();
    vi.unstubAllGlobals();
  },
);

it('keeps actual ceil-rounded print rasters inside the native pixel and dimension bounds', () => {
  for (const [width, height] of [
    [5000, 4000],
    [4000, 5000],
    [16000, 500],
    [612, 792],
  ]) {
    const scale = pdfPrintScale(width, height);
    expect(scale).toBeGreaterThan(0);
    expect(
      Math.ceil(width * scale) * Math.ceil(height * scale),
    ).toBeLessThanOrEqual(16000000);
    expect(
      Math.max(Math.ceil(width * scale), Math.ceil(height * scale)),
    ).toBeLessThanOrEqual(8192);
  }
  expect(() => pdfPrintScale(Infinity, 5)).toThrow('print_surface_limit');
});
