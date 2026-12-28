import { pdfAttachmentName } from './pdf-export';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

const statuses = [
  'available',
  'malformed',
  'unsupported',
  'encrypted',
  'limited',
] as const;
export interface PdfAttachment {
  id: string;
  name: string;
  description: string;
  type: string | null;
  size: number | null;
  status: (typeof statuses)[number];
}

function display(text: string) {
  if (typeof text !== 'string' || text.length > 512)
    throw new Error('Invalid PDF attachment metadata');
  return text.replace(/[\p{Cc}\p{Cf}]/gu, '');
}

export async function listPdfAttachments(
  doc: Pick<PDFDocumentProxy, 'getAttachments'>,
): Promise<PdfAttachment[]> {
  const files = await doc.getAttachments();
  if (!files) return [];
  if (files.size > 128) throw new Error('Too many PDF attachments');
  return Array.from(files, ([id, file]) => {
    // The reviewed worker extends the display API with non-executable facts only.
    const { type, size, status } = file as typeof file &
      Pick<PdfAttachment, 'type' | 'size' | 'status'>;
    if (
      !/^file-\d{1,3}$/.test(id) ||
      !statuses.includes(status) ||
      (size !== null && (!Number.isSafeInteger(size) || size < 0)) ||
      file.content != null
    )
      throw new Error('Invalid PDF attachment');
    return {
      id,
      name:
        display(file.filename) === file.filename
          ? file.filename || 'Unnamed attachment'
          : 'attachment.bin',
      description: display(file.description),
      type: type === null ? null : display(type),
      size,
      status,
    };
  });
}

export async function readPdfAttachment(
  doc: Pick<PDFDocumentProxy, 'getAttachmentContent'>,
  id: string,
): Promise<Uint8Array> {
  if (!/^file-\d{1,3}$/.test(id)) throw new Error('Unknown PDF attachment');
  const bytes = await doc.getAttachmentContent(id);
  if (!(bytes instanceof Uint8Array) || bytes.length > 16 * 1024 * 1024)
    throw new Error('Attachment unavailable or too large');
  return bytes;
}

export function suggestedPdfAttachmentName(
  item: PdfAttachment,
  items: PdfAttachment[],
): string {
  const seen = new Set<string>();
  for (const entry of items) {
    let base = pdfAttachmentName(entry.name);
    // Leave room for the suffix without truncating the real extension.
    if (
      seen.has(base.toUpperCase()) &&
      new TextEncoder().encode(base).length > 122
    )
      base = 'attachment.bin';
    const dot = base.lastIndexOf('.');
    const stem = dot < 0 ? base : base.slice(0, dot);
    const extension = base.slice(stem.length);
    let name = base;
    let suffix = 2;
    while (seen.has(name.toUpperCase()))
      name = stem + ' (' + suffix++ + ')' + extension;
    if (item.id === entry.id) return name;
    seen.add(name.toUpperCase());
  }
  throw new Error('Unknown PDF attachment');
}
