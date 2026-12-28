import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { PdfAttachments } from './PdfAttachments';
import { exportPdfAttachment } from '../domain/pdf-export';
import type { ShellSession } from '../domain/contracts';
import type { PdfController } from '../domain/pdf-controller';

vi.mock('../domain/pdf-export', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../domain/pdf-export')>()),
  exportPdfAttachment: vi.fn(() => Promise.resolve('saved')),
}));
const session = {} as ShellSession;
const files = ['file-0', 'file-1'].map((id) => ({
  id,
  name: 'doc.txt',
  type: 'text/plain',
  description: '',
  size: 4,
  status: 'available',
}));
it('only fetches and saves the selected file after a user action', async () => {
  const bytes = Uint8Array.of(0, 255, 128, 10);
  const readAttachment = vi.fn(() => Promise.resolve(bytes));
  const controller = {
    listAttachments: () => Promise.resolve(files),
    readAttachment,
  } as unknown as PdfController;
  const { unmount } = render(
    <PdfAttachments session={session} controller={controller} />,
  );
  const buttons = await screen.findAllByRole('button', { name: /Save/ });
  expect(readAttachment).not.toHaveBeenCalled();
  fireEvent.click(buttons[1]);
  await waitFor(() =>
    expect(exportPdfAttachment).toHaveBeenCalledWith(
      session,
      'doc (2).txt',
      bytes,
    ),
  );
  expect(readAttachment).toHaveBeenCalledWith('file-1');
  unmount();
});
it('drops a selected byte reply after dismissal', async () => {
  vi.mocked(exportPdfAttachment).mockClear();
  let finish!: (bytes: Uint8Array) => void;
  const pending = new Promise<Uint8Array>((resolve) => {
    finish = resolve;
  });
  const controller = {
    listAttachments: () => Promise.resolve(files),
    readAttachment: () => pending,
  } as unknown as PdfController;
  const { unmount } = render(
    <PdfAttachments session={session} controller={controller} />,
  );
  fireEvent.click((await screen.findAllByRole('button', { name: /Save/ }))[0]);
  unmount();
  finish(Uint8Array.of(1));
  await pending;
  expect(exportPdfAttachment).not.toHaveBeenCalled();
});
