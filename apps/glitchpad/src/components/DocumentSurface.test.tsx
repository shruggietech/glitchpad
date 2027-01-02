import { act, fireEvent, render, screen } from '@testing-library/react';
import type { TextEditorHandle } from './TextEditorSurface';
import { createRef, forwardRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { initialSessions } from '../test/fixtures';
import { DocumentSurface } from './DocumentSurface';

vi.mock('./MarkdownSurface', () => ({
  MarkdownSurface: forwardRef<
    unknown,
    {
      lifecycleFailureProbe?: boolean;
      projectionSuppressed?: boolean;
      recoveryAttempt?: number;
      session: { id: string };
    }
  >(function ThrowingMarkdownSurface(
    {
      lifecycleFailureProbe = false,
      projectionSuppressed,
      recoveryAttempt = 0,
      session,
    },
    ref,
  ) {
    void ref;
    const deterministicFailure =
      session.id === 'probe-only'
        ? lifecycleFailureProbe && recoveryAttempt === 0
        : recoveryAttempt === 0 || session.id === 'repeat-failure';
    if (!projectionSuppressed && deterministicFailure)
      throw new Error('deterministic projection failure');
    return (
      <div>
        {projectionSuppressed
          ? 'Recovered source without projection'
          : 'Fresh rendered preview'}
      </div>
    );
  }),
}));

vi.mock('./TextEditorSurface', () => ({
  TextEditorSurface: () => {
    throw new Error('private source');
  },
}));

describe('Document surface recovery', () => {
  it('offers no Markdown controls for a failed text editor', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onFailure = vi.fn();
    try {
      render(
        <DocumentSurface
          session={{ ...initialSessions[2], lifecycle: 'active' }}
          onFailure={onFailure}
          onDocumentChange={vi.fn()}
          onLanguageChange={vi.fn()}
          onMarkdownChange={vi.fn()}
        />,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Document display failed',
      );
      expect(screen.queryByRole('button')).toBeNull();
      expect(onFailure).toHaveBeenCalledWith(
        'document',
        'render',
        'document_render_failed',
      );
      expect(JSON.stringify(onFailure.mock.calls)).not.toContain('private');
    } finally {
      log.mockRestore();
    }
  });

  it('reports only a bounded document failure and keeps source recovery reachable', () => {
    const onFailure = vi.fn();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      render(
        <DocumentSurface
          session={{ ...initialSessions[3], lifecycle: 'active' }}
          onFailure={onFailure}
          onDocumentChange={vi.fn()}
          onLanguageChange={vi.fn()}
          onMarkdownChange={vi.fn()}
        />,
      );
      expect(onFailure).toHaveBeenCalledWith(
        'markdown',
        'render',
        'document_render_failed',
      );
      expect(JSON.stringify(onFailure.mock.calls)).not.toContain(
        'deterministic projection failure',
      );
      expect(screen.getByRole('button', { name: 'View source' })).toBeEnabled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it('contains the opt-in packaged lifecycle failure and succeeds on retry', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      const command = createRef<TextEditorHandle>();
      render(
        <DocumentSurface
          ref={command}
          session={{
            ...initialSessions[3],
            id: 'probe-only',
            lifecycle: 'active',
          }}
          markdownFailureProbe
          onDocumentChange={vi.fn()}
          onLanguageChange={vi.fn()}
          onMarkdownChange={vi.fn()}
        />,
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Markdown preview failed',
      );
      act(() => {
        expect(command.current?.invoke('edit')).toBe(true);
      });
      expect(
        screen.getByText('Recovered source without projection'),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry preview' }));
      expect(screen.getByText('Fresh rendered preview')).toBeInTheDocument();
    } finally {
      consoleError.mockRestore();
    }
  });

  it('keeps projection suppressed in source recovery and starts a fresh explicit retry', () => {
    const onMarkdownChange = vi.fn();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      render(
        <DocumentSurface
          session={{ ...initialSessions[3], lifecycle: 'active' }}
          onDocumentChange={vi.fn()}
          onLanguageChange={vi.fn()}
          onMarkdownChange={onMarkdownChange}
        />,
      );

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Markdown preview failed',
      );
      fireEvent.click(screen.getByRole('button', { name: 'View source' }));

      expect(
        screen.getByText('Recovered source without projection'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(onMarkdownChange).toHaveBeenCalledWith(
        initialSessions[3].id,
        initialSessions[3].revision,
        expect.objectContaining({ mode: 'source', printable: false }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Retry preview' }));

      expect(screen.getByText('Fresh rendered preview')).toBeInTheDocument();
      expect(
        screen.queryByText('Recovered source without projection'),
      ).not.toBeInTheDocument();
      expect(onMarkdownChange).toHaveBeenLastCalledWith(
        initialSessions[3].id,
        initialSessions[3].revision,
        expect.objectContaining({
          mode: 'rendered',
          render_status: 'scheduled',
        }),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it('retains source recovery independently for multiple document revisions', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const onMarkdownChange = vi.fn();
    const commonProps = {
      onDocumentChange: vi.fn(),
      onLanguageChange: vi.fn(),
      onMarkdownChange,
    };
    const first = {
      ...initialSessions[3],
      id: 'recovery-a',
      lifecycle: 'active' as const,
    };
    const second = {
      ...initialSessions[3],
      id: 'recovery-b',
      lifecycle: 'active' as const,
    };
    try {
      const view = render(<DocumentSurface session={first} {...commonProps} />);
      fireEvent.click(screen.getByRole('button', { name: 'View source' }));
      expect(
        screen.getByText('Recovered source without projection'),
      ).toBeInTheDocument();

      view.rerender(<DocumentSurface session={second} {...commonProps} />);
      fireEvent.click(screen.getByRole('button', { name: 'View source' }));
      expect(
        screen.getByText('Recovered source without projection'),
      ).toBeInTheDocument();

      view.rerender(<DocumentSurface session={first} {...commonProps} />);
      expect(
        screen.getByText('Recovered source without projection'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Retry preview' }),
      ).toBeEnabled();

      view.rerender(<DocumentSurface session={second} {...commonProps} />);
      expect(
        screen.getByText('Recovered source without projection'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Retry preview' }),
      ).toBeEnabled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it('returns repeated retry failures to contained feedback with source still available', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      render(
        <DocumentSurface
          session={{
            ...initialSessions[3],
            id: 'repeat-failure',
            lifecycle: 'active',
          }}
          onDocumentChange={vi.fn()}
          onLanguageChange={vi.fn()}
          onMarkdownChange={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'View source' }));
      fireEvent.click(screen.getByRole('button', { name: 'Retry preview' }));

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Markdown preview failed',
      );
      expect(screen.getByRole('button', { name: 'View source' })).toBeEnabled();
      expect(
        screen.getByRole('button', { name: 'Retry preview' }),
      ).toBeEnabled();
    } finally {
      consoleError.mockRestore();
    }
  });
});
