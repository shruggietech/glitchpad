import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PdfOrganizerBinding } from '../domain/pdf-edits';
import { PdfOrganizer } from './PdfOrganizer';

const invoke = vi.fn();
const close = vi.fn();
const base: PdfOrganizerBinding = {
  pages: ['a', 'b', 'c', 'd'],
  busy: false,
  canUndo: false,
  canRedo: false,
  canSave: false,
  canSaveAs: true,
  invoke,
};
const organizer = (props: Partial<PdfOrganizerBinding> = {}) => (
  <PdfOrganizer
    binding={{ ...base, ...props }}
    labels={['i', 'ii', 'iii', 'iv']}
    current={0}
    opener={null}
    onClose={close}
  />
);
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  const host = document.createElement('div');
  host.id = 'bb-overlay-root';
  document.body.append(host);
  vi.clearAllMocks();
});
afterEach(() => {
  document.getElementById('bb-overlay-root')?.remove();
});

it('uses document order for ranges and follows selected identities across revisions', () => {
  const view = render(organizer());
  expect(screen.getByRole('dialog', { name: 'Organize pages' })).toBeVisible();
  expect(button('Page 3')).toHaveAccessibleDescription('iii');
  fill('Page range', '3-4,1,3');
  click('Select pages');
  click('Page 4');
  click('Export pages');
  expect(invoke).toHaveBeenLastCalledWith({
    op: 'exportPages',
    pages: ['a', 'c'],
  });
  click('Move pages');
  expect(invoke).toHaveBeenLastCalledWith({
    op: 'arrange',
    pages: ['b', 'd', 'a', 'c'],
  });
  view.rerender(
    organizer({ pages: ['b', 'd', 'a', 'c'], canUndo: true, canSave: true }),
  );
  expect(button('Page 1')).toHaveAttribute('aria-pressed', 'false');
  expect(button('Page 3')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Page 4')).toHaveAttribute('aria-pressed', 'true');
  fill('Insert after page', '0');
  click('Move pages');
  expect(invoke).toHaveBeenLastCalledWith({
    op: 'arrange',
    pages: ['a', 'c', 'b', 'd'],
  });
  click('Remove pages');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'arrange', pages: ['b', 'd'] });
  click('Undo');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'undo' });
  view.rerender(organizer({ canRedo: true }));
  click('Redo');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'redo' });
});

it('rejects invalid ranges, destinations and removal of every page', () => {
  render(organizer());
  expect(button('Export pages')).toBeDisabled();
  click('Page 2');
  fill('Page range', '2-1');
  click('Select pages');
  expect(screen.getByLabelText('Page range')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(button('Export pages')).toBeDisabled();
  expect(button('Remove pages')).toBeDisabled();
  fill('Page range', 'all');
  click('Select pages');
  expect(button('Remove pages')).toBeDisabled();
  expect(button('Move pages')).toBeDisabled();
  fill('Insert after page', '5');
  expect(button('Insert PDFs')).toBeDisabled();
  expect(screen.getByLabelText('Insert after page')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  click('Clear selection');
  expect(button('Remove pages')).toBeDisabled();
  expect(invoke).not.toHaveBeenCalled();
});

it('offers explicit insert locations, copy for read-only files and cancel without losing the outcome', () => {
  const view = render(organizer());
  click('Insert PDFs');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'insert', before: null });
  fill('Insert after page', '1');
  click('Insert PDFs');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'insert', before: 'b' });
  expect(button('Save')).toBeDisabled();
  click('Save As');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'saveAs' });
  view.rerender(organizer({ busy: true }));
  expect(button('Insert PDFs')).toBeDisabled();
  expect(button('Save As')).toBeDisabled();
  click('Cancel operation');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'cancel' });
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).not.toHaveBeenCalled();
  view.rerender(organizer({ message: 'Write failed. Retry.', canSave: true }));
  expect(screen.getByText('Write failed. Retry.')).toBeVisible();
  click('Save');
  expect(invoke).toHaveBeenLastCalledWith({ op: 'save' });
  click('Close Organize pages');
  expect(close).toHaveBeenCalledOnce();
});

it('bounds each page window and retains selection between windows without thumbnails', () => {
  render(
    organizer({ pages: Array.from({ length: 10000 }, (_, i) => String(i)) }),
  );
  expect(screen.getAllByRole('button', { name: /^Page \d+$/ })).toHaveLength(8);
  click('Page 1');
  click('More pages');
  click('Page 9');
  click('Export pages');
  expect(invoke).toHaveBeenLastCalledWith({
    op: 'exportPages',
    pages: ['0', '8'],
  });
  click('Previous pages');
  expect(button('Page 1')).toHaveAttribute('aria-pressed', 'true');
});

it('drags the selected group in order and cancels a dropped pointer outside the list', () => {
  render(organizer());
  click('Page 1');
  click('Page 3');
  const first = button('Page 1');
  const last = button('Page 4');
  const rect = vi
    .spyOn(last, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(100, 0, 100, 100));
  const hit = vi.fn<typeof document.elementFromPoint>().mockReturnValue(last);
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: hit,
  });
  const start = { pointerId: 1, button: 0, clientX: 5, clientY: 5 };
  const end = { ...start, clientX: 180 };
  try {
    fireEvent.pointerDown(first, start);
    fireEvent.pointerMove(first, end);
    hit.mockReturnValue(null);
    fireEvent.pointerUp(first, end);
    expect(invoke).not.toHaveBeenCalled();
    hit.mockReturnValue(last);
    fireEvent.pointerDown(first, start);
    fireEvent.pointerMove(first, end);
    fireEvent.pointerUp(first, end);
    expect(invoke).toHaveBeenCalledExactlyOnceWith({
      op: 'arrange',
      pages: ['b', 'd', 'a', 'c'],
    });
  } finally {
    rect.mockRestore();
    Reflect.deleteProperty(document, 'elementFromPoint');
  }
});
