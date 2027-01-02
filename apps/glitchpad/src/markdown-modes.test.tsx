import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { projectRecoveredSession, hasUnresolvedEdits } from './domain/recovery';
import { createDraftSession } from './domain/drafts';
import { commandSetFor } from './domain/commands';
import { markdownEligibility } from './domain/markdown-contract';
import { decideTextMode } from './domain/text-document';
import { makeSession } from './test/fixtures';

const markdown = (text = '# Heading', writable = true) =>
  makeSession(
    'sample',
    'sample.md',
    'Markdown',
    text,
    { edit: writable, save: writable, search: true },
    { writable },
  );
const tools = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Document tools' }));
  fireEvent.click(screen.getByRole('menuitem', { name }));
};
const editor = () =>
  screen.getByRole('textbox', { name: 'sample.md text editor' });
const read = () =>
  screen.getByRole('button', { name: 'Read rendered document' });

describe('Markdown view authority', () => {
  it.each([8, 64, 1024])(
    'recovers exact %i-byte lines and constrains draft copies',
    (width) => {
      const bytes = (width === 1024 ? 17 : 2) * 2 ** 20;
      const content = ('A'.repeat(width - 1) + '\n').repeat(bytes / width);
      const recovered = projectRecoveredSession({
        inventory: {
          record_id: 'sample',
          display_hint: 'sample.md',
          updated_unix_ms: 10,
          expires_unix_ms: 20,
          committed_bytes: bytes,
          status: 'available',
        },
        snapshot_session_revision: 3,
        text_profile: {
          encoding: 'utf8',
          bom: 'absent',
          newlines: 'lf',
          terminal_newline: 'present',
          undecodable_bytes: 'none',
        },
        content,
      });
      expect(recovered.revision).toBe(3);
      expect(hasUnresolvedEdits(recovered)).toBe(true);
      for (const session of [
        recovered,
        createDraftSession('markdown', recovered),
      ]) {
        expect(session.text_document?.raw_text).toBe(content);
        expect(session.markdown_document?.mode).toBe('source');
        expect(commandSetFor(session).some((item) => item.id === 'edit')).toBe(
          width !== 1024,
        );
      }
    },
  );

  it('does not report a late retry on the next tab', async () => {
    render(
      <App
        sessions={[
          markdown('> '.repeat(300) + 'bounded'),
          makeSession('other', 'other.md', 'Markdown', '# Other', {
            search: true,
          }),
        ]}
      />,
    );
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'View source' }));
    fireEvent.click(read());
    fireEvent.keyDown(screen.getByRole('article'), {
      ctrlKey: true,
      key: 'Tab',
    });
    await screen.findByRole('heading', { name: 'Other' });
    expect(
      screen.queryByText(
        /Completed Read|Preview unavailable|Rendering preview…/,
      ),
    ).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([16 * 2 ** 20, 16 * 2 ** 20 + 1, 32 * 2 ** 20, 32 * 2 ** 20 + 1])(
    'limits restored modes and tools at %i bytes',
    (size) => {
      for (const writable of [true, false]) {
        const s = markdown('content', writable);
        s.text_document!.source_bytes = size;
        s.text_document!.mode = decideTextMode(size);
        s.markdown_document!.eligibility = markdownEligibility(size);
        s.source_id = 'fixture';
        for (const mode of ['rendered', 'source'] as const) {
          s.markdown_document!.mode = mode;
          const ids = commandSetFor(s).map((c) => c.id);
          const full = size <= 16 * 2 ** 20;
          const large = size > 32 * 2 ** 20;
          const source = !large && (!full || mode === 'source');
          expect(ids.includes('edit')).toBe(full);
          expect(ids.includes('large_text_tools')).toBe(large);
          expect(ids.includes('document_details')).toBe(source);
          expect(ids.includes('toggle_wrap')).toBe(source);
          for (const action of ['undo', 'redo', 'indent', 'outdent'] as const)
            expect(ids.includes(action)).toBe(source && writable);
          expect(ids).toContain('go_to_line');
        }
      }
    },
  );

  it.each(['ctrlKey', 'metaKey'])(
    'routes %s+E with immediate focus and undo',
    async (key) => {
      render(<App sessions={[markdown()]} />);
      const article = await screen.findByRole('article');
      await screen.findByRole('heading', { name: 'Heading' });
      fireEvent.keyDown(article, { key: 'e', [key]: true });
      await waitFor(() => expect(editor()).toHaveFocus());
      const view = EditorView.findFromDOM(editor())!;
      act(() =>
        view.dispatch({
          changes: { from: view.state.doc.length, insert: ' edited' },
        }),
      );
      fireEvent.keyDown(editor(), { key: 'e', [key]: true });
      await screen.findByRole('heading', { name: 'Heading edited' });
      await waitFor(() => expect(article).toHaveFocus());
      fireEvent.click(
        screen.getByRole('button', { name: 'Edit document source' }),
      );
      await waitFor(() => expect(editor()).toHaveFocus());
      expect(EditorView.findFromDOM(editor())).toBe(view);
      tools('Undo');
      await waitFor(() => expect(view.state.doc.toString()).toBe('# Heading'));
    },
  );

  it('restores the reading position only for the same open document', async () => {
    render(
      <App
        sessions={[
          markdown(),
          makeSession('other', 'other.md', 'Markdown', '# Other', {
            search: true,
          }),
        ]}
      />,
    );
    await screen.findByRole('heading', { name: 'Heading' });
    const article = screen.getByRole('article');
    article.scrollTop = 240;
    fireEvent.scroll(article);
    fireEvent.keyDown(article, { ctrlKey: true, key: 'Tab' });
    const other = await screen.findByRole('heading', { name: 'Other' });
    expect(screen.getByRole('article').scrollTop).toBe(0);
    fireEvent.keyDown(other, { ctrlKey: true, key: 'Tab' });
    await screen.findByRole('heading', { name: 'Heading' });
    await waitFor(() =>
      expect(screen.getByRole('article').scrollTop).toBe(240),
    );
  });
  it('retains a dirty source caret and undo history across tab changes', async () => {
    render(
      <App
        sessions={[
          markdown(),
          makeSession('other', 'other.md', 'Markdown', '# Other', {
            search: true,
          }),
        ]}
      />,
    );
    await screen.findByRole('heading', { name: 'Heading' });
    tools('Edit');
    const view = EditorView.findFromDOM(
      await screen.findByRole('textbox', { name: 'sample.md text editor' }),
    )!;
    act(() =>
      view.dispatch({
        changes: { from: 9, insert: '!' },
        selection: { anchor: 10 },
      }),
    );
    fireEvent.keyDown(editor(), { ctrlKey: true, key: 'Tab' });
    const other = await screen.findByRole('heading', { name: 'Other' });
    fireEvent.keyDown(other, { ctrlKey: true, key: 'Tab' });
    const current = EditorView.findFromDOM(
      await screen.findByRole('textbox', { name: 'sample.md text editor' }),
    )!;
    expect(current.state.selection.main.head).toBe(10);
    tools('Undo');
    await waitFor(() => expect(current.state.doc.toString()).toBe('# Heading'));
  });
  it('keeps a direct return after cancelling Go to line', async () => {
    render(<App sessions={[markdown()]} />);
    fireEvent.keyDown(await screen.findByRole('heading', { name: 'Heading' }), {
      ctrlKey: true,
      key: 'g',
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(editor()).toHaveFocus());
    fireEvent.click(read());
    await waitFor(() => expect(screen.getByRole('article')).toHaveFocus());
  });
  it('keeps source inspection read-only with a direct path back', async () => {
    render(<App sessions={[markdown('# Read only', false)]} />);
    await screen.findByRole('heading', { name: 'Read only' });
    fireEvent.click(
      screen.getByRole('button', { name: 'View document source' }),
    );
    expect(editor()).toHaveAttribute('contenteditable', 'false');
    fireEvent.click(read());
    await waitFor(() => expect(screen.getByRole('article')).toHaveFocus());
  });

  it('routes Tools Read through recovery without losing the editor or its history', async () => {
    vi.stubEnv('VITE_GLITCHPAD_RECOVERY_PROBES', '1');
    try {
      render(<App sessions={[markdown()]} />);
      await screen.findByRole('heading', { name: 'Heading' });
      act(() => {
        window.dispatchEvent(
          new CustomEvent('glitchpad:test-recovery', {
            detail: { stage: 'projection' },
          }),
        );
      });
      await screen.findByRole('alert');
      fireEvent.click(screen.getByRole('button', { name: 'View source' }));
      const view = EditorView.findFromDOM(editor());
      tools('Read');
      await screen.findByRole('heading', { name: 'Heading' });
      expect(screen.queryByText(/preview is paused/)).toBeNull();
      await screen.findByText('Completed Read.');
      tools('Edit');
      await waitFor(() => expect(editor()).toHaveFocus());
      expect(EditorView.findFromDOM(editor())).toBe(view);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('reports a persistent limit, keeps edits and allows a revised preview', async () => {
    render(<App sessions={[markdown('> '.repeat(300) + 'bounded')]} />);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'View source' }));
    tools('Read');
    await screen.findByRole('alert');
    expect(screen.queryByText('Completed Read.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View source' }));
    const view = EditorView.findFromDOM(editor())!;
    act(() =>
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: '# Fixed' },
      }),
    );
    fireEvent.click(read());
    await screen.findByRole('heading', { name: 'Fixed' });
    tools('Edit');
    tools('Undo');
    await waitFor(() => expect(view.state.doc.toString()).toContain('bounded'));
  });
});
