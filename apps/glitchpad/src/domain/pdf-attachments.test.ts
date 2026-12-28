import { expect, test, vi } from 'vitest';
import {
  listPdfAttachments,
  readPdfAttachment,
  suggestedPdfAttachmentName,
  type PdfAttachment,
} from './pdf-attachments';

function item(name: string, id = 'file-0'): PdfAttachment {
  return {
    name,
    description: '',
    id,
    type: null,
    size: null,
    status: 'available',
  };
}

test('suggestions are unique after normalization and cannot be paths or device names', () => {
  const list = [
    'report.txt',
    '../report.txt',
    'REPORT.txt',
    'report (2).txt',
    'nul .bin',
    'aux',
    'LPT¹.txt',
    'C:\\x:y/z',
    'x\u202egpj.exe',
    '..',
    'a'.repeat(512),
  ].map((s, i) => item(s, 'file-' + i));
  const names = list.map((entry) => suggestedPdfAttachmentName(entry, list));
  expect(names[0]).toBe('report.txt');
  expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
  for (const name of names) {
    expect(name).not.toMatch(
      /[<>:"/\\|?*\u202e]|^(nul|aux|lpt1)(\s*\.|$)|[. ]$|^\./i,
    );
    expect(name.length).toBeGreaterThan(0);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(128);
  }
});

test('metadata is separate from a single explicit byte request', async () => {
  const attachment = {
    ...item('a.txt'),
    filename: 'a.txt',
    rawFilename: 'a.txt',
  };
  const doc = {
    getAttachments: vi.fn(() =>
      Promise.resolve(new Map([['file-0', attachment]])),
    ),
    getAttachmentContent: vi.fn(() => Promise.resolve(Uint8Array.of(0, 255))),
  };
  expect(await listPdfAttachments(doc)).toEqual([item('a.txt')]);
  expect(doc.getAttachmentContent).not.toHaveBeenCalled();
  expect(await readPdfAttachment(doc, 'file-0')).toEqual(Uint8Array.of(0, 255));
  expect(doc.getAttachmentContent).toHaveBeenCalledWith('file-0');
  expect(
    await listPdfAttachments({ getAttachments: () => Promise.resolve(null) }),
  ).toEqual([]);
  await expect(
    readPdfAttachment(
      { getAttachmentContent: () => Promise.resolve(null) },
      'file-0',
    ),
  ).rejects.toThrow();
  await expect(
    readPdfAttachment(
      {
        getAttachmentContent: () =>
          Promise.resolve(new Uint8Array(16 * 1024 * 1024 + 1)),
      },
      'file-0',
    ),
  ).rejects.toThrow();
  attachment.filename = 'x'.repeat(513);
  await expect(listPdfAttachments(doc)).rejects.toThrow();
});
