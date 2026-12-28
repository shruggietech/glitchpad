import { describe, expect, it, vi } from 'vitest';
import { noSourceCapabilities } from './contracts';
import { createPdfSession } from './pdf-source-gateway';
import { exportPdfAttachment, pdfAttachmentName } from './pdf-export';

const identity = {
  authority: 'synthetic' as const,
  scope: 'fixture',
  token: 'opaque',
  strength: 'strong' as const,
};
const session = (kind: 'file' | 'document_uri' = 'file') =>
  createPdfSession(
    {
      kind,
      identity,
      display_name: 'original.pdf',
      claimed_media_type: 'application/pdf',
      byte_length: 45,
      modified_unix_ms: null,
      capabilities: { ...noSourceCapabilities(), read: true },
    },
    'parent',
    { identity, byte_length: 45, modified_unix_nanos: null, change_token: 'a' },
    'pdf',
  );
const bytes = Uint8Array.of(0, 0xff, 10, 0, 128);

describe('PDF attachment export', () => {
  it('keeps bounded Unicode suggestions, never paths or misleading control sequences', () => {
    expect(pdfAttachmentName('Résumé 文档.txt')).toBe('Résumé 文档.txt');
    for (const name of [
      '../.ssh/id_rsa',
      'C:\\boot.ini',
      'file:stream',
      'CON.txt',
      'PRN ',
      'NUL.log',
      'com¹.txt',
      'LPT9',
      'aux .log',
      'nul',
      '..',
      '\u202egnp.exe',
      'doc\u0000name',
      'file\nfile',
      '.hidden',
      'CONIN$',
      '/',
      'a'.repeat(200),
      '文'.repeat(100),
    ]) {
      expect(pdfAttachmentName(name), name).toBe('attachment.bin');
    }
  });
  it('uses a new destination for the exact selected bytes, without touching the session', async () => {
    const pdf = session();
    const before = JSON.stringify(pdf);
    const call = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    expect(await exportPdfAttachment(pdf, '../../evil', bytes, call)).toBe(
      'saved',
    );
    expect(call).toHaveBeenCalledWith('save_desktop_source_as', {
      originalSourceId: 'parent',
      expectedOriginalRevision: pdf.external_revision,
      bytes: [0, 255, 10, 0, 128],
      suggestedName: 'attachment.bin',
      createOnly: true,
    });
    expect(
      await exportPdfAttachment(pdf, 'empty', new Uint8Array(), call),
    ).toBe('cancelled');
    expect(JSON.stringify(pdf)).toBe(before);
  });
  it('verifies the SAF receipt and releases only the exported destination', async () => {
    const pdf = session('document_uri');
    const before = JSON.stringify(pdf);
    const call = vi
      .fn()
      .mockImplementationOnce(
        (_cmd: string, { request }: { request: { operation_id: string } }) => ({
          operation_id: request.operation_id,
          previous_source_id: 'parent',
          new_source: { source_id: 'output' },
          byte_count: 5,
        }),
      );
    expect(await exportPdfAttachment(pdf, 'folder/file', bytes, call)).toBe(
      'saved',
    );
    expect(call).toHaveBeenCalledWith('save_android_source_as', {
      request: {
        operation_id: expect.stringMatching(/^\d+$/) as string,
        source_id: 'parent',
        expected_external_revision: pdf.external_revision,
        bytes: [0, 255, 10, 0, 128],
        suggested_name: 'attachment.bin',
        media_type: 'application/octet-stream',
      },
    });
    expect(call).toHaveBeenLastCalledWith('close_android_source', {
      sourceId: 'output',
    });
    expect(JSON.stringify(pdf)).toBe(before);
  });
  it('distinguishes dismissal, grant refusal, stale sources, collisions and invalid receipts without exposing private errors', async () => {
    const pdf = session('document_uri');
    const call = vi
      .fn()
      .mockRejectedValueOnce({ context: { reason: 'picker_cancelled' } })
      .mockRejectedValueOnce({ category: 'permission_revoked' })
      .mockRejectedValueOnce({ context: { reason: 'destination_conflict' } })
      .mockRejectedValueOnce(new Error('content://private'))
      .mockResolvedValueOnce({
        previous_source_id: 'parent',
        new_source: { source_id: 'parent' },
        byte_count: 5,
      });
    expect(await exportPdfAttachment(pdf, 'a', bytes, call)).toBe('cancelled');
    for (const reason of [
      'permission_revoked',
      'destination_conflict',
      'write_failed',
      'invalid_receipt',
    ]) {
      await expect(exportPdfAttachment(pdf, 'a', bytes, call)).rejects.toThrow(
        reason,
      );
    }
    expect(call).toHaveBeenCalledTimes(5);
  });
  it('releases the temporary grant even when the byte count is wrong', async () => {
    const call = vi
      .fn()
      .mockImplementationOnce(
        (_cmd: string, { request }: { request: { operation_id: string } }) => ({
          operation_id: request.operation_id,
          previous_source_id: 'parent',
          new_source: { source_id: 'output' },
          byte_count: 4,
        }),
      );
    await expect(
      exportPdfAttachment(session('document_uri'), 'binary', bytes, call),
    ).rejects.toThrow('invalid_receipt');
    expect(call).toHaveBeenLastCalledWith('close_android_source', {
      sourceId: 'output',
    });
  });
  it('never closes a parent or unrelated source on a mismatched operation', async () => {
    for (const id of ['parent', 'unrelated']) {
      const call = vi.fn().mockResolvedValue({
        operation_id: 'wrong',
        previous_source_id: 'parent',
        new_source: { source_id: id },
        byte_count: 5,
      });
      await expect(
        exportPdfAttachment(session('document_uri'), 'binary', bytes, call),
      ).rejects.toThrow('invalid_receipt');
      expect(call).toHaveBeenCalledTimes(1);
    }
  });
  it('refuses missing authority, stale sources and excess bytes before prompting', async () => {
    const call = vi.fn(),
      pdf = session();
    for (const invalid of [
      { source_id: null },
      { external_revision: null },
      { source_state: 'changed' as const },
    ]) {
      await expect(
        exportPdfAttachment({ ...pdf, ...invalid }, 'a', bytes, call),
      ).rejects.toThrow();
    }
    await expect(
      exportPdfAttachment(pdf, 'a', new Uint8Array(16 * 1024 * 1024 + 1), call),
    ).rejects.toThrow('budget_exceeded');
    expect(call).not.toHaveBeenCalled();
  });
});
