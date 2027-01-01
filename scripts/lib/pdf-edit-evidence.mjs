import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const editInput = digest(
  readFileSync(new URL('../../fixtures/pdf/s063-form.pdf', import.meta.url)),
);

export function validateEditing(row, android) {
  if (
    !row ||
    row.input_sha256 !== editInput ||
    !/^[a-f0-9]{64}$/u.test(row.output_sha256) ||
    row.output_sha256 === editInput ||
    !Number.isSafeInteger(row.output_bytes) ||
    row.output_bytes < 1 ||
    row.output_bytes > (android ? 8 : 16) * 1024 * 1024 ||
    row.field !== 'Ada' ||
    row.undo_redo !== true ||
    row.method !== (android ? 'provider_copy' : 'atomic_replace') ||
    row.original_preserved !== android
  )
    throw Error('PDF editing proof missing or inconsistent');
}

// The controlled fixture uses literal ASCII values. This byte check runs on
// each host, including runners without qpdf. The independent structural and
// rendering checks operate on the retained PDFs.
export function verifyEditedBytes(row, android, bytes) {
  validateEditing(row, android);
  if (
    bytes.length !== row.output_bytes ||
    digest(bytes) !== row.output_sha256 ||
    ![
      '%PDF-',
      '/V (Ada) /AP',
      '/Contents (Reviewed) /GPKind (note)',
      '/Contents (Signed) /GPKind (signature)',
    ].every((s) => bytes.includes(s)) ||
    !bytes.subarray(-64).toString('ascii').trimEnd().endsWith('%%EOF')
  )
    throw Error('PDF edited output mismatch');
}
