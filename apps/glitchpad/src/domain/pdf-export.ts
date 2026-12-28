import { invoke } from '@tauri-apps/api/core';
import {
  pickerCancelled,
  saveFailureReason,
} from './android-authoring-gateway';
import type { NativeInvoke } from './android-restoration-gateway';
import type { AndroidSaveAsReceipt, ShellSession } from './contracts';
import { createSaveOperationId } from './request-id';

const FALLBACK = 'attachment.bin';
/** Suggest a single portable name. Never silently lop off a potentially significant suffix. */
export function pdfAttachmentName(raw: string): string {
  if (!raw || raw.length > 512) return FALLBACK;
  const name = raw.normalize('NFKC').trim();
  const base = name.split('.')[0].trim();
  if (
    !name ||
    name.startsWith('.') ||
    name.endsWith('.') ||
    /[<>:"/\\|?*\p{C}\p{Zl}\p{Zp}]/u.test(name) ||
    /^(?:con|conin\$|conout\$|prn|nul|aux|com[0-9]|lpt[0-9])$/iu.test(base) ||
    new TextEncoder().encode(name).length > 128
  )
    return FALLBACK;
  return name;
}

/** Only a user-selected independent destination. No opening, rebinding or text serialization. */
export async function exportPdfAttachment(
  session: ShellSession,
  name: string,
  bytes: Uint8Array,
  call: NativeInvoke = invoke,
): Promise<'saved' | 'cancelled'> {
  const { source_id: source, external_revision: revision } = session;
  if (
    !source ||
    !revision ||
    !session.pdf_document ||
    session.source_state !== 'available' ||
    !session.source.capabilities.read ||
    session.source.kind === 'memory'
  )
    throw new Error('source_changed');
  if (bytes.byteLength > 16 * 1024 * 1024) throw new Error('budget_exceeded');
  const suggestion = pdfAttachmentName(name);
  let result: unknown;
  const android = session.source.kind === 'document_uri';
  const operationId = android ? createSaveOperationId() : null;
  try {
    result = android
      ? await call('save_android_source_as', {
          request: {
            operation_id: operationId,
            source_id: source,
            expected_external_revision: revision,
            suggested_name: suggestion,
            media_type: 'application/octet-stream',
            bytes: Array.from(bytes),
          },
        })
      : await call('save_desktop_source_as', {
          originalSourceId: source,
          expectedOriginalRevision: revision,
          createOnly: true,
          suggestedName: suggestion,
          bytes: Array.from(bytes),
        });
  } catch (error) {
    if (pickerCancelled(error)) return 'cancelled';
    // Keep raw provider errors and destination paths outside the exposed error chain.
    return Promise.reject(new Error(saveFailureReason(error)));
  }
  if (!android) {
    if (typeof result !== 'boolean') throw new Error('invalid_receipt');
    return result ? 'saved' : 'cancelled';
  }
  const receipt = result as AndroidSaveAsReceipt | null;
  const destination = receipt?.new_source?.source_id;
  if (
    !receipt ||
    receipt.operation_id !== operationId ||
    receipt.previous_source_id !== source ||
    typeof destination !== 'string' ||
    !destination ||
    destination === source
  )
    throw new Error('invalid_receipt');
  try {
    await call('close_android_source', { sourceId: destination });
  } catch {
    throw new Error('destination_release_failed');
  }
  if (receipt.byte_count !== bytes.byteLength)
    throw new Error('invalid_receipt');
  return 'saved';
}
