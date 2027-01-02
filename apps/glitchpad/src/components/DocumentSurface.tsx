import { isOfficeRenderer } from '../domain/office-format';
import { Button } from '../../../../brand/web/react/server';
import {
  forwardRef,
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useState,
} from 'react';
import {
  reportRecoveryFailure,
  type RecoveryFailureReporter,
} from '../bootstrap-recovery';

import type {
  LanguageDecision,
  MarkdownDocumentState,
  MermaidDocumentState,
  ShellSession,
  TextDocumentState,
} from '../domain/contracts';
import type {
  MarkdownExternalLinkGateway,
  MarkdownLocalAssetGateway,
} from '../domain/markdown-gateway';
import { MarkdownSurface } from './MarkdownSurface';
import {
  TextEditorSurface,
  type TextEditorHandle,
  type EditorCommandState,
} from './TextEditorSurface';
import { LargeTextSurface } from './LargeTextSurface';
import { MermaidSurface } from './MermaidSurface';
import { ImageSurface } from './ImageSurface';
const DocxSurface = lazy(() =>
  import('./DocxSurface').then((module) => ({ default: module.DocxSurface })),
);
const PdfSurface = lazy(() =>
  import('./PdfSurface').then((module) => ({ default: module.PdfSurface })),
);
import type { PdfDocumentState } from '../domain/pdf-contract';
import type { ImageDocumentState } from '../domain/image-contract';
import type { MetadataContribution } from '../domain/metadata';
import { DocumentErrorBoundary } from './DocumentErrorBoundary';

interface DocumentSurfaceProps {
  pdfOrganizer?: import('../domain/pdf-edits').PdfOrganizerBinding;
  onPdfChange?: (
    id: string,
    expectedRevision: number,
    state: PdfDocumentState,
  ) => void;
  session: ShellSession | null;
  onCommandStateChange?: (state: EditorCommandState) => void;
  onFailure?: RecoveryFailureReporter;
  markdownFailureProbe?: boolean;
  recoveryProbeGeneration?: number;
  canOpen?: boolean;
  onOpen?: () => void;
  labelledByTab?: boolean;
  onDocumentChange: (
    id: string,
    expectedRevision: number,
    document: TextDocumentState,
    revision: number,
  ) => void;
  onLanguageChange: (
    id: string,
    expectedRevision: number,
    language: LanguageDecision,
  ) => void;
  onMarkdownChange: (
    id: string,
    expectedRevision: number,
    markdown: MarkdownDocumentState,
  ) => void;
  onMermaidChange?: (
    id: string,
    expectedRevision: number,
    mermaid: MermaidDocumentState,
  ) => void;
  externalLinkGateway?: MarkdownExternalLinkGateway;
  localAssetGateway?: MarkdownLocalAssetGateway;
  onOpenMetadata?: (opener: HTMLElement) => void;
  onMetadataContribution?: (contribution: MetadataContribution) => void;
  onImageChange?: (
    id: string,
    expectedRevision: number,
    image: ImageDocumentState,
  ) => void;
}

// A failed render unmounts the normal command handle. Keep the same source
// transition available to Tools, the toolbar and the keyboard in the fallback.
const RecoverySourceAction = forwardRef<
  TextEditorHandle,
  { enter: () => void }
>(function RecoverySourceAction({ enter }, ref) {
  useImperativeHandle(ref, () => ({
    invoke(command) {
      if (command !== 'edit') return false;
      enter();
      return true;
    },
    selectRange: () => false,
  }));
  return <Button onClick={enter}>View source</Button>;
});

export const DocumentSurface = forwardRef<
  TextEditorHandle,
  DocumentSurfaceProps
>(function DocumentSurface(
  {
    session,
    onFailure,
    markdownFailureProbe = false,
    recoveryProbeGeneration = 0,
    canOpen = false,
    onOpen,
    labelledByTab = false,
    onCommandStateChange,
    onDocumentChange,
    onLanguageChange,
    onMarkdownChange,
    onMermaidChange,
    externalLinkGateway,
    localAssetGateway,
    onOpenMetadata,
    onMetadataContribution,
    onImageChange,
    pdfOrganizer,
    onPdfChange,
  },
  ref,
) {
  const [markdownRecoveries, setMarkdownRecoveries] = useState(
    () =>
      new Map<
        string,
        {
          documentKey: string;
          attempt: number;
          sourceMode: boolean;
        }
      >(),
  );
  const [lifecycleFailureDocument, setLifecycleFailureDocument] = useState<
    string | null
  >(null);
  const sessionDocumentKey = session
    ? `${session.id}:${session.revision}`
    : null;
  useEffect(() => {
    if (
      markdownFailureProbe &&
      lifecycleFailureDocument === null &&
      sessionDocumentKey &&
      session?.renderer.id === 'markdown'
    )
      setLifecycleFailureDocument(sessionDocumentKey);
  }, [
    lifecycleFailureDocument,
    markdownFailureProbe,
    session?.renderer.id,
    sessionDocumentKey,
  ]);

  if (!session) {
    return (
      <section
        className="document-surface empty-surface"
        aria-label="Document surface"
      >
        <div className="empty-state">
          <p>No document is open</p>
          {canOpen && (
            <button type="button" onClick={onOpen}>
              Open file…
            </button>
          )}
        </div>
      </section>
    );
  }

  const currentDocumentKey = sessionDocumentKey!;
  const markdownRecovery = markdownRecoveries.get(session.id);
  const recoveryAttempt =
    markdownRecovery?.documentKey === currentDocumentKey
      ? markdownRecovery.attempt
      : 0;
  const projectionSuppressed =
    markdownRecovery?.documentKey === currentDocumentKey &&
    markdownRecovery.sourceMode;
  const publishRecoveryMode = (mode: 'rendered' | 'source') => {
    onMarkdownChange(session.id, session.revision, {
      mode,
      eligibility: session.markdown_document?.eligibility ?? 'full',
      render_revision:
        mode === 'source'
          ? (session.markdown_document?.render_revision ?? null)
          : null,
      render_status: mode === 'source' ? 'failed' : 'scheduled',
      printable: false,
      outline_count: 0,
      source_selection: session.markdown_document?.source_selection ?? null,
    });
  };
  const focusAfterRecovery = (selector: string) => {
    requestAnimationFrame(() => {
      document
        .getElementById('panel-' + session.id)
        ?.querySelector<HTMLElement>(selector)
        ?.focus({ preventScroll: true });
    });
  };
  const enterRecoverySource = (reset?: () => void) => {
    setMarkdownRecoveries((current) => {
      const next = new Map(current);
      next.set(session.id, {
        documentKey: currentDocumentKey,
        attempt: recoveryAttempt,
        sourceMode: true,
      });
      return next;
    });
    focusAfterRecovery('.markdown-source-mode .cm-content');
    publishRecoveryMode('source');
    reset?.();
  };
  const retryMarkdownPreview = (reset?: () => void) => {
    setMarkdownRecoveries((current) => {
      const next = new Map(current);
      next.set(session.id, {
        documentKey: currentDocumentKey,
        attempt: recoveryAttempt + 1,
        sourceMode: false,
      });
      return next;
    });
    focusAfterRecovery('.markdown-rendered-mode article');
    publishRecoveryMode('rendered');
    reset?.();
  };

  const presentation = isOfficeRenderer(session.renderer.id) ? (
    <Suspense fallback={<p role="status">Loading Word reader…</p>}>
      <DocxSurface
        ref={ref}
        key={
          session.id +
          ':' +
          session.revision +
          ':' +
          (session.source_state ?? '')
        }
        session={session}
        onOpenMetadata={onOpenMetadata}
        externalLinkGateway={externalLinkGateway}
        onMetadataContribution={onMetadataContribution}
      />
    </Suspense>
  ) : session.pdf_document ? (
    <Suspense fallback={<p role="status">Loading PDF renderer…</p>}>
      <PdfSurface
        ref={ref}
        key={session.id}
        session={session}
        pdfOrganizer={pdfOrganizer}
        onPdfChange={onPdfChange}
        onOpenMetadata={onOpenMetadata}
        externalLinkGateway={externalLinkGateway}
        onMetadataContribution={onMetadataContribution}
      />
    </Suspense>
  ) : session.image_document ? (
    <ImageSurface
      ref={ref}
      key={session.id}
      session={session}
      recoveryProbeGeneration={recoveryProbeGeneration}
      onImageChange={onImageChange}
      onOpenMetadata={onOpenMetadata}
    />
  ) : session.text_document ? (
    session.text_document.mode === 'refused' ? (
      <p className="document-limit" role="alert">
        This text source exceeds the 256 MiB viewing limit. Use a streaming log
        viewer or command-line pager for this file.
      </p>
    ) : session.text_document.mode === 'large_read_only' ? (
      <LargeTextSurface ref={ref} session={session} />
    ) : session.renderer.id === 'markdown' ? (
      <div className="markdown-recovery-layout">
        {projectionSuppressed && (
          <div className="markdown-recovery-banner" role="status">
            <p>
              Rendered preview is paused after a contained failure. Source
              remains available.
            </p>
            <button type="button" onClick={() => retryMarkdownPreview()}>
              Retry preview
            </button>
          </div>
        )}
        <MarkdownSurface
          onCommandStateChange={onCommandStateChange}
          onFailure={onFailure}
          key={`${session.id}:${recoveryProbeGeneration}`}
          ref={ref}
          session={session}
          projectionSuppressed={projectionSuppressed}
          recoveryAttempt={recoveryAttempt}
          lifecycleFailureProbe={
            lifecycleFailureDocument === currentDocumentKey
          }
          onEnterRecoverySource={() => enterRecoverySource()}
          onRetryPreview={() => retryMarkdownPreview()}
          onDocumentChange={onDocumentChange}
          onLanguageChange={onLanguageChange}
          onMarkdownChange={onMarkdownChange}
          externalLinkGateway={externalLinkGateway}
          localAssetGateway={localAssetGateway}
          onOpenMetadata={onOpenMetadata}
          onMetadataContribution={onMetadataContribution}
        />
      </div>
    ) : session.renderer.id === 'mermaid' ? (
      <MermaidSurface
        onCommandStateChange={onCommandStateChange}
        key={session.id}
        ref={ref}
        session={session}
        onDocumentChange={onDocumentChange}
        onLanguageChange={onLanguageChange}
        onMermaidChange={onMermaidChange ?? (() => undefined)}
        onOpenMetadata={onOpenMetadata}
        onMetadataContribution={onMetadataContribution}
      />
    ) : (
      <TextEditorSurface
        onCommandStateChange={onCommandStateChange}
        ref={ref}
        session={session}
        onDocumentChange={onDocumentChange}
        onLanguageChange={onLanguageChange}
      />
    )
  ) : (
    <pre className="document-content">{session.content}</pre>
  );
  const markdown = session.renderer.id === 'markdown';
  const canRecover =
    markdown &&
    session.text_document?.mode === 'editable' &&
    (session.markdown_document?.eligibility ?? 'full') === 'full';
  const resetKey = `${session.id}:${session.revision}:${session.renderer.id}:${session.markdown_document?.mode ?? ''}:${recoveryAttempt}`;

  return (
    <section
      className="document-surface"
      data-performance-renderer={session.renderer.id}
      data-performance-revision={session.revision}
      id={`panel-${session.id}`}
      role={labelledByTab ? 'tabpanel' : 'region'}
      aria-labelledby={labelledByTab ? `tab-${session.id}` : undefined}
      aria-label={labelledByTab ? undefined : session.source.display_name}
      tabIndex={0}
    >
      <DocumentErrorBoundary
        resetKey={resetKey}
        onError={() =>
          reportRecoveryFailure(
            onFailure,
            markdown ? 'markdown' : 'document',
            'render',
            'document_render_failed',
          )
        }
        fallback={({ reset }) => (
          <div className="document-render-failure">
            <div role="alert">
              <h2>
                <svg
                  aria-hidden="true"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v6m0 4h.01" />
                </svg>
                {canRecover
                  ? 'Markdown preview failed'
                  : 'Document display failed'}
              </h2>
              <p>
                {canRecover
                  ? 'View the source to read the file, or try the preview again.'
                  : 'Try reopening the file or open another document.'}
              </p>
            </div>
            {canRecover && (
              <div className="document-recovery-actions">
                <RecoverySourceAction
                  ref={ref}
                  enter={() => enterRecoverySource(reset)}
                />
                <Button
                  variant="secondary"
                  onClick={() => retryMarkdownPreview(reset)}
                >
                  Retry preview
                </Button>
              </div>
            )}
          </div>
        )}
      >
        {presentation}
      </DocumentErrorBoundary>
    </section>
  );
});
