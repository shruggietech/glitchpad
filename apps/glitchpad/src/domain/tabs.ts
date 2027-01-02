import { initialMarkdownState } from './markdown-contract';
import { currentPdf } from './pdf-edits';
import { sessionPages, type PdfChange } from './pdf-operations';
import { isOfficeRenderer } from './office-format';
import { integrityOf } from './recovery';
import { externalRevisionMatches } from './contracts';
import type {
  DestructiveTransition,
  DestructiveTransitionKind,
  ShellSession,
} from './contracts';
import {
  canSaveInPlace,
  hasUnresolvedEdits,
  requestTransition,
  type ResolutionDecision,
} from './recovery';
import {
  markSourceMetadataUnavailable,
  mergeMetadataContribution,
  mergeSourceMetadataSnapshot,
  projectSessionMetadata,
  type MetadataContribution,
} from './metadata';

export const DEFAULT_INLINE_TAB_CAPACITY = 5;
export const DESKTOP_CHROME_MAX_PX = 80;
export const REFERENCE_HEIGHT_PX = 800;

export interface TabState {
  sessions: ShellSession[];
  activeId: string | null;
  overflowOpen: boolean;
  announcement: string;
  pendingTransition: DestructiveTransition | null;
}

export type TabAction =
  | ({ type: 'pdf_revision'; id: string; expectedRevision: number } & PdfChange)
  | { type: 'pdf_conflict'; id: string; expectedRevision: number }
  | {
      type: 'update_pdf';
      id: string;
      expectedRevision: number;
      pdf: import('./pdf-contract').PdfDocumentState;
    }
  | {
      type: 'destination_save_started';
      id: string;
      revision: number;
      operationId?: string;
    }
  | { type: 'destination_save_finished'; id: string }
  | {
      type: 'destination_saved';
      id: string;
      receipt: import('./contracts').AndroidDestinationReceipt;
    }
  | {
      type: 'update_image';
      id: string;
      expectedRevision: number;
      image: import('./image-contract').ImageDocumentState;
    }
  | { type: 'open'; session: ShellSession }
  | { type: 'activate'; id: string }
  | { type: 'close'; id: string }
  | { type: 'request_transition'; id: string; kind: DestructiveTransitionKind }
  | { type: 'resolve_transition'; decision: ResolutionDecision }
  | { type: 'reorder'; id: string; offset: -1 | 1 }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'first' }
  | { type: 'last' }
  | { type: 'toggle_overflow'; open?: boolean }
  | {
      type: 'update_text';
      id: string;
      expectedRevision: number;
      revision: number;
      document: import('./contracts').TextDocumentState;
    }
  | {
      type: 'update_markdown';
      id: string;
      expectedRevision: number;
      markdown: import('./contracts').MarkdownDocumentState;
    }
  | {
      type: 'update_mermaid';
      id: string;
      expectedRevision: number;
      mermaid: import('./contracts').MermaidDocumentState;
    }
  | {
      type: 'update_language';
      id: string;
      expectedRevision: number;
      language: import('./contracts').LanguageDecision;
    }
  | { type: 'update_metadata'; contribution: MetadataContribution }
  | {
      type: 'refresh_metadata';
      id: string;
      expectedRevision: number;
      expectedExternalRevision: import('./contracts').ExternalRevision | null;
      source: import('./contracts').SourceMetadataSnapshot;
    }
  | {
      type: 'metadata_unavailable';
      id: string;
      expectedRevision: number;
      sourceId: string;
    }
  | {
      type: 'save_completed';
      id: string;
      receipt: import('./contracts').SaveReceipt;
    };

export interface TabProjection {
  inline: ShellSession[];
  overflow: ShellSession[];
}

export const createTabState = (sessions: ShellSession[]): TabState => {
  const active =
    sessions.find(({ lifecycle }) => lifecycle === 'active') ??
    sessions[0] ??
    null;
  return {
    sessions: sessions.map((session) => ({
      ...session,
      lifecycle: active && session.id === active.id ? 'active' : 'background',
      focus: active && session.id === active.id ? 'active' : 'background',
      integrity:
        session.integrity ??
        (session.lifecycle === 'conflicted'
          ? 'conflicted'
          : session.dirty
            ? 'dirty'
            : 'clean'),
    })),
    activeId: active?.id ?? null,
    overflowOpen: false,
    pendingTransition: null,
    announcement: active
      ? `${active.source.display_name} active`
      : 'No document is open',
  };
};

export const projectTabs = (
  state: TabState,
  capacity = DEFAULT_INLINE_TAB_CAPACITY,
): TabProjection => {
  const boundedCapacity = Math.max(1, capacity);
  if (state.sessions.length <= boundedCapacity) {
    return { inline: state.sessions, overflow: [] };
  }

  const activeIndex = state.sessions.findIndex(
    ({ id }) => id === state.activeId,
  );
  const selectedIndexes = new Set<number>();
  if (activeIndex >= 0) selectedIndexes.add(activeIndex);
  for (
    let distance = 0;
    selectedIndexes.size < boundedCapacity && distance < state.sessions.length;
    distance += 1
  ) {
    const before = activeIndex - distance;
    const after = activeIndex + distance;
    if (before >= 0) selectedIndexes.add(before);
    if (selectedIndexes.size < boundedCapacity && after < state.sessions.length)
      selectedIndexes.add(after);
  }

  return {
    inline: state.sessions.filter((_, index) => selectedIndexes.has(index)),
    overflow: state.sessions.filter((_, index) => !selectedIndexes.has(index)),
  };
};

export const tabReducer = (state: TabState, action: TabAction): TabState => {
  switch (action.type) {
    case 'pdf_conflict':
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === action.id &&
          s.pdf_edits &&
          s.revision === action.expectedRevision
            ? { ...s, integrity: 'conflicted', source_state: 'changed' }
            : s,
        ),
      };
    case 'pdf_revision': {
      const target = state.sessions.find((s) => s.id === action.id);
      const { history, receipt } = action;
      if (
        !target?.pdf_document ||
        target.revision !== action.expectedRevision ||
        (receipt
          ? target.destination_save_revision !== target.revision
          : target.destination_save_revision != null)
      )
        return state;
      const current = currentPdf(history);
      const dirty = current.id !== history.committed;
      const revision = target.revision + 1;
      const navigation = target.pdf_document.navigation;
      const previous = sessionPages(target)[navigation.page];
      const position = current.pages.indexOf(previous);
      const updated: ShellSession = {
        ...target,
        revision,
        pdf_edits: history,
        dirty,
        pdf_document: {
          ...target.pdf_document,
          page_count: current.pages.length,
          navigation: {
            ...navigation,
            page:
              position < 0
                ? Math.min(navigation.page, current.pages.length - 1)
                : position,
            target: null,
          },
        },
        metadata: undefined,
        integrity:
          !receipt && target.integrity === 'recovery_only'
            ? 'recovery_only'
            : !receipt && target.source_state === 'changed' && dirty
              ? 'conflicted'
              : dirty
                ? 'dirty'
                : 'clean',
        saved_revision: dirty ? target.saved_revision : revision,
        ...(receipt
          ? {
              source: receipt.descriptor,
              source_id: receipt.source_id,
              external_revision: receipt.external_revision,
              source_state: 'available',
              destination_save_revision: null,
              destination_save_operation_id: null,
            }
          : {}),
      };
      const next = {
        ...state,
        sessions: state.sessions.map((s) => (s === target ? updated : s)),
      };
      const transition = state.pendingTransition;
      if (
        receipt &&
        !dirty &&
        transition?.target_session_id === target.id &&
        transition.status === 'saving'
      )
        return completeTransition(next, target.id, transition.kind);
      return next;
    }
    case 'update_pdf':
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === action.id &&
          s.revision === action.expectedRevision &&
          s.pdf_document?.owner_id === action.pdf.owner_id
            ? {
                ...s,
                pdf_document: action.pdf,
                renderer: {
                  ...s.renderer,
                  capabilities: {
                    ...s.renderer.capabilities,
                    view: action.pdf.capabilities.view,
                    navigate: action.pdf.capabilities.navigate,
                    search: action.pdf.capabilities.search,
                    zoom: action.pdf.capabilities.zoom,
                    copy: action.pdf.capabilities.text_selection,
                    edit: false,
                    save: Boolean(s.pdf_edits),
                  },
                },
              }
            : s,
        ),
      };
    case 'destination_save_started':
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === action.id && s.revision === action.revision
            ? {
                ...s,
                destination_save_revision: action.revision,
                destination_save_operation_id: action.operationId ?? null,
              }
            : s,
        ),
      };
    case 'destination_save_finished':
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === action.id
            ? {
                ...s,
                destination_save_revision: null,
                destination_save_operation_id: null,
              }
            : s,
        ),
      };
    case 'destination_saved': {
      const target = state.sessions.find((s) => s.id === action.id);
      if (
        !target ||
        target.destination_save_revision !== action.receipt.saved_revision
      )
        return state;
      const exact = target.revision === action.receipt.saved_revision;
      const saved = {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === target.id
            ? {
                ...s,
                source: action.receipt.source.descriptor,
                source_id: action.receipt.source.source_id,
                external_revision: action.receipt.source.external_revision,
                source_state: 'available' as const,
                saved_revision: action.receipt.saved_revision,
                destination_save_revision: null,
                dirty: !exact,
                integrity: exact ? ('clean' as const) : ('dirty' as const),
                edit_origin: s.edit_origin ?? ('copy' as const),
                copy_source: undefined,
                metadata: undefined,
              }
            : s,
        ),
      };
      return exact &&
        saved.pendingTransition?.target_session_id === target.id &&
        saved.pendingTransition.status === 'saving'
        ? completeTransition(saved, target.id, saved.pendingTransition.kind)
        : {
            ...saved,
            pendingTransition:
              saved.pendingTransition?.target_session_id === target.id
                ? null
                : saved.pendingTransition,
          };
    }
    case 'open': {
      const existing = state.sessions.find(
        (s) =>
          s.id === action.session.id ||
          Boolean(
            s.pdf_document &&
            s.source_id &&
            s.source_id === action.session.source_id,
          ),
      );
      if (existing) return activate(state, existing.id);
      return activate(
        { ...state, sessions: [...state.sessions, action.session] },
        action.session.id,
      );
    }
    case 'activate':
      return activate(state, action.id);
    case 'close':
      return requestDestructiveTransition(state, action.id, 'close');
    case 'request_transition':
      return requestDestructiveTransition(state, action.id, action.kind);
    case 'resolve_transition':
      return resolveTransition(state, action.decision);
    case 'reorder':
      return reorder(state, action.id, action.offset);
    case 'next':
      return cycle(state, 1);
    case 'previous':
      return cycle(state, -1);
    case 'first':
      return state.sessions[0] ? activate(state, state.sessions[0].id) : state;
    case 'last': {
      const last = state.sessions.at(-1);
      return last ? activate(state, last.id) : state;
    }
    case 'toggle_overflow':
      return { ...state, overflowOpen: action.open ?? !state.overflowOpen };
    case 'update_text':
      return updateText(state, action);
    case 'update_markdown':
      return {
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === action.id &&
          session.revision === action.expectedRevision
            ? { ...session, markdown_document: action.markdown }
            : session,
        ),
      };
    case 'update_mermaid':
      return {
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === action.id &&
          session.revision === action.expectedRevision
            ? { ...session, mermaid_document: action.mermaid }
            : session,
        ),
      };
    case 'update_language':
      return {
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === action.id &&
          session.revision === action.expectedRevision &&
          session.text_document
            ? {
                ...session,
                text_document: {
                  ...session.text_document,
                  language: action.language,
                },
              }
            : session,
        ),
      };
    case 'update_metadata': {
      const target = state.sessions.find(
        ({ id }) => id === action.contribution.session_id,
      );
      if (!target) return state;
      const metadata = mergeMetadataContribution(
        target,
        target.metadata ?? projectSessionMetadata(target),
        action.contribution,
      );
      if (!metadata) return state;
      return {
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === target.id ? { ...session, metadata } : session,
        ),
      };
    }
    case 'update_image': {
      const target = state.sessions.find(
        (s) =>
          s.id === action.id &&
          s.revision === action.expectedRevision &&
          s.image_document,
      );
      if (!target) return state;
      const metadata = target.metadata
        ? {
            ...target.metadata,
            facts: target.metadata.facts.filter(
              (f) => !f.key.startsWith('image.'),
            ),
          }
        : undefined;
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === target.id
            ? { ...target, image_document: action.image, metadata }
            : s,
        ),
      };
    }
    case 'refresh_metadata': {
      const target = state.sessions.find(
        (session) =>
          session.id === action.id &&
          session.revision === action.expectedRevision,
      );
      if (
        !target ||
        target.source_id !== action.source.source_id ||
        JSON.stringify(target.external_revision ?? null) !==
          JSON.stringify(action.expectedExternalRevision)
      )
        return state;
      if (
        (target.image_document || isOfficeRenderer(target.renderer.id)) &&
        (target.source_state === 'unavailable' ||
          JSON.stringify(target.external_revision) !==
            JSON.stringify(action.source.external_revision))
      ) {
        const refreshed = {
          ...target,
          revision: target.revision + 1,
          saved_revision: target.revision + 1,
          source: {
            ...target.source,
            byte_length: action.source.external_revision.byte_length,
          },
          external_revision: action.source.external_revision,
          source_state: 'available' as const,
          image_document: target.image_document
            ? {
                ...target.image_document,
                descriptor: null,
                metadata: null,
                family_state: null,
                selection: null,
                status: 'idle' as const,
              }
            : null,
          metadata: undefined,
        };
        const metadata = mergeSourceMetadataSnapshot(
          refreshed,
          projectSessionMetadata(refreshed),
          action.source,
        );
        if (!metadata) return state;
        return {
          ...state,
          sessions: state.sessions.map((s) =>
            s.id === target.id ? { ...refreshed, metadata } : s,
          ),
        };
      }
      const metadata = mergeSourceMetadataSnapshot(
        target,
        target.metadata ?? projectSessionMetadata(target),
        action.source,
      );
      if (!metadata) return state;
      return {
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === target.id ? { ...target, metadata } : session,
        ),
      };
    }
    case 'metadata_unavailable': {
      const target = state.sessions.find(
        (session) =>
          session.id === action.id &&
          session.revision === action.expectedRevision,
      );
      if (!target || target.source_id !== action.sourceId) return state;
      if (target.image_document || isOfficeRenderer(target.renderer.id)) {
        if (target.source_state === 'unavailable') return state;
        const unavailable = {
          ...target,
          revision: target.revision + 1,
          source_state: 'unavailable' as const,
          image_document: target.image_document
            ? {
                ...target.image_document,
                descriptor: null,
                metadata: null,
                family_state: null,
                selection: null,
                status: 'failed' as const,
              }
            : null,
          metadata: undefined,
        };
        return {
          ...state,
          sessions: state.sessions.map((s) =>
            s.id === target.id
              ? {
                  ...unavailable,
                  metadata: markSourceMetadataUnavailable(
                    unavailable,
                    projectSessionMetadata(unavailable),
                  ),
                }
              : s,
          ),
        };
      }
      const snapshot = target.metadata ?? projectSessionMetadata(target);
      return {
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === target.id
            ? {
                ...target,
                metadata: markSourceMetadataUnavailable(target, snapshot),
              }
            : session,
        ),
      };
    }
    case 'save_completed': {
      const target = state.sessions.find((session) => session.id === action.id);
      const receipt = action.receipt;
      if (
        !target ||
        target.source_id !== receipt.source_id ||
        target.destination_save_revision !==
          receipt.accepted_session_revision ||
        target.destination_save_operation_id !== receipt.operation_id ||
        receipt.accepted_session_revision > target.revision ||
        !externalRevisionMatches(
          target.external_revision,
          receipt.previous_external_revision,
        ) ||
        (target.source_state ?? 'available') !== 'available' ||
        integrityOf(target) === 'conflicted'
      )
        return state;
      const exact = target.revision === receipt.accepted_session_revision;
      const saved: TabState = {
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === target.id
            ? {
                ...session,
                dirty: !exact,
                integrity: exact ? 'clean' : 'dirty',
                saved_revision: receipt.accepted_session_revision,
                pending_save: null,
                recovery_coverage: exact ? 'none' : session.recovery_coverage,
                external_revision: receipt.new_external_revision,
                source: {
                  ...session.source,
                  byte_length: receipt.new_external_revision.byte_length,
                },
              }
            : session,
        ),
        announcement: exact
          ? target.source.display_name + ' saved durably'
          : 'Earlier revision saved. Newer edits remain unsaved.',
      };
      const transition = saved.pendingTransition;
      if (
        transition?.target_session_id !== target.id ||
        transition.status !== 'saving' ||
        transition.save_intent !== 'save'
      )
        return saved;
      return exact
        ? completeTransition(saved, target.id, transition.kind)
        : { ...saved, pendingTransition: null };
    }
  }
};

const updateText = (
  state: TabState,
  action: Extract<TabAction, { type: 'update_text' }>,
): TabState => ({
  ...state,
  sessions: state.sessions.map((session) =>
    session.id === action.id && session.revision === action.expectedRevision
      ? {
          ...session,
          content: action.document.normalized_text,
          text_document: action.document,
          ...(session.markdown_document && {
            markdown_document: initialMarkdownState(
              action.document.source_bytes,
              'source',
            ),
          }),
          revision: action.revision,
          dirty: true,
          integrity: 'dirty',
          pending_save: null,
          recovery_coverage: 'stale',
        }
      : session,
  ),
});

const activate = (state: TabState, id: string): TabState => {
  const target = state.sessions.find((session) => session.id === id);
  if (!target) return state;
  return {
    ...state,
    activeId: id,
    overflowOpen: false,
    announcement: `${target.source.display_name} active`,
    sessions: state.sessions.map((session) => ({
      ...session,
      lifecycle: session.id === id ? 'active' : 'background',
      focus: session.id === id ? 'active' : 'background',
    })),
  };
};

const requestDestructiveTransition = (
  state: TabState,
  id: string,
  kind: DestructiveTransitionKind,
): TabState => {
  if (state.pendingTransition) return state;
  const target = state.sessions.find((session) => session.id === id);
  if (!target) return state;
  if (target.destination_save_revision != null)
    return {
      ...state,
      announcement: 'A save is pending. Wait for its result before closing.',
    };
  if (!hasUnresolvedEdits(target)) return completeTransition(state, id, kind);
  return {
    ...state,
    pendingTransition: requestTransition(target, kind),
    announcement: `${target.source.display_name} has unsaved changes. Choose how to continue.`,
  };
};

const resolveTransition = (
  state: TabState,
  decision: ResolutionDecision,
): TabState => {
  const transition = state.pendingTransition;
  if (!transition) return state;
  const target = state.sessions.find(
    ({ id }) => id === transition.target_session_id,
  );
  if (!target) return { ...state, pendingTransition: null };
  if (target.destination_save_revision != null) return state;
  if (target.revision !== transition.requested_session_revision) {
    return {
      ...state,
      pendingTransition: requestTransition(target, transition.kind),
      announcement: `${target.source.display_name} changed while the decision was open. Review the current unsaved changes.`,
    };
  }
  if (decision === 'cancel') {
    return {
      ...state,
      pendingTransition: null,
      announcement: `${transition.kind} cancelled. ${target.source.display_name} remains open with unsaved changes.`,
    };
  }
  if (decision === 'discard') {
    return completeTransition(
      { ...state, pendingTransition: null },
      target.id,
      transition.kind,
    );
  }
  if (decision === 'save' && !canSaveInPlace(target)) {
    return {
      ...state,
      announcement: `In-place save is unavailable for ${target.source.display_name}. Use Save As, discard, or cancel.`,
    };
  }
  const label = decision === 'save' ? 'Save' : 'Save As';
  return {
    ...state,
    pendingTransition: {
      ...transition,
      status: 'saving',
      save_intent: decision,
    },
    announcement: `${label} requested for ${target.source.display_name}. Waiting for a durable save receipt; the document remains open.`,
  };
};

const completeTransition = (
  state: TabState,
  id: string,
  kind: DestructiveTransitionKind,
): TabState => {
  if (kind !== 'reload') return disposeSession(state, id, kind);
  const target = state.sessions.find((session) => session.id === id);
  if (!target) return state;
  return {
    ...state,
    sessions: state.sessions.map((session) =>
      session.id === id
        ? {
            ...session,
            ...(session.pdf_edits
              ? { pdf_edits: undefined, revision: session.revision + 1 }
              : {}),
            dirty: false,
            integrity: 'clean',
            pending_save: null,
            recovery_coverage: 'none',
          }
        : session,
    ),
    pendingTransition: null,
    announcement: `${target.source.display_name} reload authorized after resolving local edits.`,
  };
};

const disposeSession = (
  state: TabState,
  id: string,
  kind: DestructiveTransitionKind,
): TabState => {
  const closingIndex = state.sessions.findIndex((session) => session.id === id);
  if (closingIndex < 0) return state;
  const closing = state.sessions[closingIndex];
  const sessions = state.sessions.filter((session) => session.id !== id);
  if (state.activeId !== id) {
    return {
      ...state,
      sessions,
      pendingTransition: null,
      announcement: `${closing.source.display_name} ${kind === 'close' ? 'closed' : `${kind} resolved`}`,
    };
  }
  const successor =
    sessions[Math.min(closingIndex, sessions.length - 1)] ?? null;
  return {
    ...state,
    sessions: sessions.map((session) => ({
      ...session,
      lifecycle: session.id === successor?.id ? 'active' : 'background',
      focus: session.id === successor?.id ? 'active' : 'background',
    })),
    activeId: successor?.id ?? null,
    overflowOpen: false,
    pendingTransition: null,
    announcement: successor
      ? `${closing.source.display_name} closed. ${successor.source.display_name} active`
      : 'No document is open',
  };
};

const reorder = (state: TabState, id: string, offset: -1 | 1): TabState => {
  const sourceIndex = state.sessions.findIndex((session) => session.id === id);
  const destination = sourceIndex + offset;
  if (
    sourceIndex < 0 ||
    destination < 0 ||
    destination >= state.sessions.length
  )
    return state;
  const sessions = [...state.sessions];
  const [session] = sessions.splice(sourceIndex, 1);
  if (!session) return state;
  sessions.splice(destination, 0, session);
  return {
    ...state,
    sessions,
    announcement: `${session.source.display_name} moved to position ${destination + 1}`,
  };
};

const cycle = (state: TabState, offset: -1 | 1): TabState => {
  if (state.sessions.length === 0) return state;
  const current = Math.max(
    0,
    state.sessions.findIndex(({ id }) => id === state.activeId),
  );
  const destination =
    (current + offset + state.sessions.length) % state.sessions.length;
  const target = state.sessions[destination];
  return target ? activate(state, target.id) : state;
};
