import { PdfPresentation, beginPresentation } from './PdfPresentation';
import {
  selectPdfMatch,
  capturePdfSelection,
  restorePdfSelection,
} from '../domain/pdf-navigation';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Button,
  Field,
  Select,
  TextInput,
} from '../../../../brand/web/react/server';
import type { ShellSession } from '../domain/contracts';
import { PdfController } from '../domain/pdf-controller';
import { createPdfSourceLease } from '../domain/pdf-source-gateway';
import {
  classifyPdfFailure,
  pdfFailureMessage,
  pdfPlatform,
  type PdfErrorCode,
  type PdfDocumentState,
} from '../domain/pdf-contract';
import {
  continuousFits,
  anchoredPdfOffset,
  measurePdfScrollCeiling,
  pageAtOffset,
  pdfGeometry,
  pdfPageWidth,
} from '../domain/pdf-viewport';
import type { TextEditorHandle } from './TextEditorSurface';
import {
  PdfPageCanvas,
  pdfViewKey,
  type PdfPageMetrics,
} from './PdfPageCanvas';
import { PdfOrganizer } from './PdfOrganizer';
import type { PdfOrganizerBinding } from '../domain/pdf-edits';
import { TaskSurface } from './TaskSurface';
import {
  PdfNavigationTools,
  type PdfNavigationHandle,
} from './PdfNavigationTools';
import { PdfPrintTools, type PdfPrintHandle } from './PdfPrintTools';
import type { PdfSearchMatch } from '../domain/pdf-contract';
import {
  rendererContribution,
  type MetadataContribution,
} from '../domain/metadata';
import type { MarkdownExternalLinkGateway } from '../domain/markdown-gateway';
import { writeClipboardText } from '../domain/clipboard-gateway';
import { PdfMarkup } from './PdfMarkup';
import { captureAnchor, type SelectionAnchor } from './PdfMarkLayer';
import './PdfSurface.css';

interface Props {
  pdfOrganizer?: PdfOrganizerBinding;
  externalLinkGateway?: MarkdownExternalLinkGateway;
  onMetadataContribution?: (value: MetadataContribution) => void;
  session: ShellSession;
  onPdfChange?: (
    id: string,
    expectedRevision: number,
    state: PdfDocumentState,
  ) => void;
  onOpenMetadata?: (opener: HTMLElement) => void;
}
export const PdfSurface = forwardRef<TextEditorHandle, Props>(
  function PdfSurface(
    {
      session,
      pdfOrganizer,
      onPdfChange,
      onOpenMetadata,
      externalLinkGateway,
      onMetadataContribution,
    },
    handleRef,
  ) {
    const resume = useRef(session.pdf_document?.navigation);
    resume.current = session.pdf_document?.navigation;
    const navigationTools = useRef<PdfNavigationHandle>(null);
    const printTools = useRef<PdfPrintHandle>(null);
    const [labels, setLabels] = useState<string[]>([]);
    const [selectedMatch, setSelectedMatch] = useState<PdfSearchMatch | null>(
      null,
    );
    const controller = useMemo(
      () => new PdfController(session.id, resume.current),
      [session.id, session.revision],
    );
    const [state, setState] = useState(controller.state);
    const [visible, setVisible] = useState(
      document.visibilityState !== 'hidden',
    );
    const [failure, setFailure] = useState<PdfErrorCode | null>(null);
    const [pageFailures, setPageFailures] = useState(
      new Map<number, { key: string; error: PdfErrorCode }>(),
    );
    const [preparation, setPreparation] = useState<string | null>(null);
    const [password, setPassword] = useState('');
    const [retry, setRetry] = useState(0);
    const anchor = useRef<SelectionAnchor | null>(null);
    const [task, setTask] = useState<
      'view' | 'page' | 'organize' | 'markup' | null
    >(null);
    const [presentation, setPresentation] = useState<ReturnType<
      typeof beginPresentation
    > | null>(null);
    useEffect(() => () => presentation?.release(), [presentation]);
    const opener = useRef<HTMLElement | null>(null);
    const [pageDraft, setPageDraft] = useState('1');
    const [pageError, setPageError] = useState<string | null>(null);
    const [zoomDraft, setZoomDraft] = useState('100');
    const pane = useRef<HTMLDivElement>(null);
    const savedSelection = useRef<ReturnType<typeof capturePdfSelection>>(null);
    useEffect(() => {
      const remember = () => {
        if (!pane.current) return;
        const selected = capturePdfSelection(pane.current);
        if (selected) {
          savedSelection.current = selected;
          anchor.current = captureAnchor(
            pane.current,
            controller.state.navigation.rotation,
          );
        }
      };
      const clearAnchor = () => {
        anchor.current = null;
      };
      const reader = pane.current;
      reader?.addEventListener('pointerdown', clearAnchor);
      document.addEventListener('selectionchange', remember);
      return () => {
        reader?.removeEventListener('pointerdown', clearAnchor);
        document.removeEventListener('selectionchange', remember);
        savedSelection.current = null;
        anchor.current = null;
      };
    }, [controller]);
    const preparationAbort = useRef<AbortController | null>(null);
    const [viewport, setViewport] = useState({ width: 640, height: 480 });
    const [scrollTop, setScrollTop] = useState(0);
    const scrollFrame = useRef<number | null>(null);
    const scrollIntent = useRef(false);
    const [maximumScroll, setMaximumScroll] = useState(8_000_000);
    const [metrics, setMetrics] = useState(
      new Map<number, { key: string; value: PdfPageMetrics }>(),
    );
    const [ready, setReady] = useState(new Map<number, string>());
    const callbacks = useRef({
      onPdfChange,
      onOpenMetadata,
      onMetadataContribution,
    });
    callbacks.current = { onPdfChange, onOpenMetadata, onMetadataContribution };
    const view = state.navigation;
    const horizontal = view.axis === 'horizontal';
    const axis = horizontal ? 'scrollLeft' : 'scrollTop';
    const pageWidth = pdfPageWidth(view.layout, viewport.width);
    const key = pdfViewKey(
      view,
      pageWidth,
      viewport.height,
      state.reduced_cache,
    );
    const platform = pdfPlatform(session);
    const count = state.page_count ?? 0;
    const currentMetrics = metrics.get(view.page);
    const effectiveScale =
      currentMetrics?.key === key ? currentMetrics.value.scale : null;
    const currentReady =
      state.capabilities.view && ready.get(view.page) === key;
    const geometry = useMemo(
      () =>
        pdfGeometry(
          count,
          view.layout,
          horizontal,
          viewport,
          new Map(
            [...metrics]
              .filter(([, entry]) => entry.key === key)
              .map(([page, entry]) => [page, entry.value]),
          ),
        ),
      [count, view.layout, horizontal, viewport, metrics, key],
    );
    const { offsets } = geometry;
    const fits = continuousFits(offsets, maximumScroll);
    const flow = geometry.window(
      scrollTop,
      horizontal ? viewport.width : viewport.height,
      state.reduced_cache,
    );
    const tooMany = flow.overflow;
    const single = view.layout === 'single' || !fits || tooMany;
    const start = single ? view.page : flow.start;
    const end = single ? view.page : flow.end;
    const rendered =
      state.capabilities.view && !presentation
        ? Array.from(
            { length: Math.max(0, end - start + 1) },
            (_, index) => index + start,
          )
        : [];
    const layoutKey = [key, axis, view.layout].join(':');
    const previousGeometry = useRef({
      offsets,
      layoutKey,
      single,
      request: view.request,
    });
    useLayoutEffect(() => {
      const previous = previousGeometry.current;
      previousGeometry.current = {
        offsets,
        layoutKey,
        single,
        request: view.request,
      };
      const element = pane.current;
      if (!element || !state.capabilities.view) return;
      if (
        previous.single !== single ||
        previous.layoutKey !== layoutKey ||
        previous.request !== view.request ||
        previous.offsets.length !== offsets.length
      ) {
        scrollIntent.current = false;
        const target = single ? 0 : offsets[geometry.group(view.page)];
        element.scrollTop = horizontal ? 0 : target;
        element.scrollLeft = horizontal ? target : 0;
      } else if (!single && previous.offsets !== offsets) {
        element[axis] = anchoredPdfOffset(
          previous.offsets,
          offsets,
          element[axis],
          scrollIntent.current ? undefined : geometry.group(view.page),
        );
      }
      setScrollTop(element[axis]);
    }, [
      axis,
      geometry,
      offsets,
      layoutKey,
      single,
      state.capabilities.view,
      view.request,
      view.page,
    ]);
    const openTask = (next: 'view' | 'page', target?: HTMLElement) => {
      if (!state.capabilities.view) return;
      opener.current = target ?? (document.activeElement as HTMLElement);
      setPageDraft(String(view.page + 1));
      setPageError(null);
      setTask(next);
    };
    const onMetrics = useCallback(
      (page: number, renderKey: string, value: PdfPageMetrics) =>
        setMetrics((previous) => {
          const known = previous.get(page);
          if (
            known?.key === renderKey &&
            known.value.width === value.width &&
            known.value.height === value.height &&
            known.value.scale === value.scale
          )
            return previous;
          const next = new Map(previous);
          next.set(page, { key: renderKey, value });
          return next;
        }),
      [],
    );
    const onReady = useCallback(
      (
        page: number,
        renderKey: string,
        value: boolean,
        error?: PdfErrorCode,
      ) => {
        setPageFailures((previous) => {
          const known = previous.get(page);
          if (error) {
            if (known?.key === renderKey && known.error === error)
              return previous;
            const next = new Map(previous);
            next.set(page, { key: renderKey, error });
            return next;
          }
          if (known?.key !== renderKey) return previous;
          const next = new Map(previous);
          next.delete(page);
          return next;
        });
        setReady((previous) => {
          if (
            (value && previous.get(page) === renderKey) ||
            (!value && previous.get(page) !== renderKey)
          )
            return previous;
          const next = new Map(previous);
          if (value) next.set(page, renderKey);
          else next.delete(page);
          return next;
        });
      },
      [],
    );
    useEffect(
      () =>
        controller.subscribe((next) => {
          setState(next);
          callbacks.current.onPdfChange?.(session.id, session.revision, next);
        }),
      [controller, session.id, session.revision],
    );
    useEffect(() => () => controller.dispose(), [controller]);
    useEffect(() => {
      const update = () => setVisible(document.visibilityState !== 'hidden');
      document.addEventListener('visibilitychange', update);
      return () => document.removeEventListener('visibilitychange', update);
    }, []);
    useEffect(() => {
      if (!visible) {
        controller.cancel();
        return;
      }
      let active = true;
      const abort = new AbortController();
      preparationAbort.current = abort;
      setPreparation(null);
      setFailure(null);
      void createPdfSourceLease(session, undefined, undefined, {
        signal: abort.signal,
        onProgress(processed, total) {
          if (active)
            setPreparation(
              'Preparing PDF: ' +
                (processed / 1048576).toFixed(1) +
                ' MiB' +
                (total === null
                  ? ''
                  : ' of ' + (total / 1048576).toFixed(1) + ' MiB'),
            );
        },
      })
        .then((lease) => {
          if (!active) {
            void lease.close();
            return;
          }
          setPreparation(null);
          return controller.open(lease);
        })
        .catch((error) => {
          if (active) {
            setPreparation(null);
            setFailure(classifyPdfFailure(error));
            controller.sourceFailed(error);
          }
        });
      return () => {
        active = false;
        abort.abort();
        if (preparationAbort.current === abort) preparationAbort.current = null;
        controller.cancel();
      };
    }, [controller, session.source_state, retry, visible]);
    useEffect(() => {
      const element = pane.current;
      if (!element) return;
      if (presentation) return;
      const measure = () =>
        setViewport({
          width: Math.max(48, element.clientWidth - 16),
          height: Math.max(48, element.clientHeight - 16),
        });
      measure();
      setMaximumScroll(measurePdfScrollCeiling(document));
      const observer =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(measure);
      observer?.observe(element);
      return () => {
        observer?.disconnect();
        if (scrollFrame.current !== null)
          cancelAnimationFrame(scrollFrame.current);
        scrollFrame.current = null;
      };
    }, [presentation]);
    useEffect(() => {
      if (
        !state.capabilities.view ||
        (!fits && view.layout !== 'single') ||
        tooMany
      ) {
        if (state.capabilities.view && (!fits || tooMany))
          controller.reduceCache();
      }
    }, [controller, state.capabilities.view, fits, tooMany, view.layout]);
    useEffect(() => {
      if (!currentReady || !pane.current) return;
      let active = true;
      if (view.target && effectiveScale !== null)
        void controller
          .targetOffset(view.page, effectiveScale, view.rotation, view.target)
          .then((point) => {
            if (active && pane.current) {
              const origin = single
                ? { left: 0, top: 0 }
                : geometry.position(view.page);
              pane.current.scrollTop = origin.top + point.y;
              pane.current.scrollLeft = origin.left + point.x;
              setScrollTop(pane.current[axis]);
            }
          })
          .catch(() => undefined);
      const restored =
        savedSelection.current &&
        restorePdfSelection(pane.current, savedSelection.current);
      if (!restored && selectedMatch?.page === view.page) {
        const layer = pane.current.querySelector<HTMLElement>(
          '.pdf-page[data-current=true] .pdf-text-layer',
        );
        if (layer) {
          if (selectPdfMatch(layer, selectedMatch, pane.current))
            setScrollTop(pane.current[axis]);
        }
      }
      return () => {
        active = false;
      };
    }, [
      controller,
      currentReady,
      view.page,
      view.request,
      view.rotation,
      view.target,
      effectiveScale,
      selectedMatch,
      single,
      layoutKey,
    ]);
    const zoom = (factor: number) => {
      if (!state.capabilities.zoom) return false;
      controller.setView({
        fit: 'custom',
        zoom: Math.min(
          8,
          Math.max(0.1, (effectiveScale ?? view.zoom) * factor),
        ),
      });
      return true;
    };
    const go = (page: number) => {
      try {
        controller.navigate(page);
        return true;
      } catch {
        return false;
      }
    };
    const cancel = () => {
      preparationAbort.current?.abort();
      setPreparation(null);
      controller.cancel();
    };
    useImperativeHandle(handleRef, () => ({
      invoke(command, target) {
        if (command === 'print' && target)
          return printTools.current?.open(target) ?? false;
        if (navigationTools.current?.invoke(command, target)) return true;
        if (command === 'copy') {
          const selection = window.getSelection()?.toString();
          if (!selection) return false;
          return writeClipboardText(selection)
            .then(() => true)
            .catch(() => false);
        }
        if (command === 'metadata' && target) {
          callbacks.current.onOpenMetadata?.(target);
          return true;
        }
        if (!state.capabilities.view) return false;
        if (command === 'zoom_in') return zoom(1.25);
        if (command === 'zoom_out') return zoom(0.8);
        if (command === 'fit') {
          controller.setView({ fit: 'page' });
          return true;
        }
        if (command === 'previous_page') return go(view.page - 1);
        if (command === 'next_page') return go(view.page + 1);
        if (command === 'go_to_line') {
          openTask('page', target);
          return true;
        }
        return false;
      },
      selectRange() {
        return false;
      },
      dismissModal() {
        if (task) {
          if ((task === 'organize' || task === 'markup') && pdfOrganizer?.busy)
            pdfOrganizer.invoke({ op: 'cancel' });
          else setTask(null);
          return true;
        }
        if (state.state === 'password_required') {
          setPassword('');
          cancel();
          return true;
        }
        return false;
      },
    }));
    useEffect(() => {
      if (!state.capabilities.inspect_metadata) return;
      let active = true;
      void controller
        .metadata(view.page)
        .then((facts) => {
          if (active)
            callbacks.current.onMetadataContribution?.(
              rendererContribution(session, facts, session.revision),
            );
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [
      controller,
      state.capabilities.inspect_metadata,
      view.page,
      session.id,
      session.revision,
    ]);
    useEffect(() => {
      if (!state.capabilities.view) {
        setTask((open) =>
          open === 'organize' || open === 'markup' ? open : null,
        );
        setSelectedMatch(null);
        setPresentation(null);
      }
    }, [state.capabilities.view]);
    const pageFailure = pageFailures.get(view.page);
    const renderError = pageFailure?.key === key ? pageFailure.error : null;
    const errorCode = failure ?? state.error ?? renderError;
    const status = errorCode
      ? pdfFailureMessage(errorCode, platform)
      : (preparation ??
        (state.state === 'loading'
          ? 'Loading PDF…'
          : state.state === 'cancelled'
            ? 'PDF viewing paused.'
            : state.capabilities.view && !currentReady
              ? 'Rendering PDF page…'
              : 'Waiting for PDF…'));
    return (
      <div
        className="pdf-layout"
        data-pdf-owner={state.owner_id}
        data-pdf-state={state.state}
        data-pdf-error={errorCode ?? undefined}
        data-pdf-ready={currentReady}
        data-pdf-worker={controller.workerReady}
        data-pdf-engine="6.5.438"
        data-pdf-layout={single ? 'single' : view.layout}
        data-pdf-axis={view.axis ?? 'vertical'}
        data-pdf-surfaces={rendered.length}
        data-pdf-observations={JSON.stringify(controller.resourceObservations)}
        data-pdf-surface-bytes={controller.resourceCounts.surfaceBytes}
      >
        {presentation && state.capabilities.view && (
          <PdfPresentation
            view={view}
            controller={controller}
            count={count}
            platform={platform}
            opener={opener.current}
            request={presentation}
            exit={() => setPresentation(null)}
          />
        )}
        <div className="pdf-controls" role="group" aria-label="PDF controls">
          <Button
            variant="ghost"
            disabled={!state.capabilities.navigate || view.page === 0}
            onClick={() => go(view.page - 1)}
            aria-label="Previous page"
          >
            ‹
          </Button>
          <Button
            variant="ghost"
            disabled={!state.capabilities.navigate}
            onClick={(event) => openTask('page', event.currentTarget)}
            aria-label="Go to page"
            aria-describedby="pdf-current-page"
          >
            <span className="pdf-page-counter">
              {count
                ? String(view.page + 1) +
                  ' / ' +
                  String(count) +
                  (labels[view.page] ? ' (' + labels[view.page] + ')' : '')
                : 'PDF'}
            </span>
          </Button>
          <span
            id="pdf-current-page"
            className="visually-hidden"
            aria-live="polite"
          >
            {count
              ? 'Page ' +
                String(view.page + 1) +
                ' of ' +
                String(count) +
                (labels[view.page] ? ', label ' + labels[view.page] : '')
              : 'PDF loading'}
          </span>
          <Button
            variant="ghost"
            disabled={!state.capabilities.navigate || view.page + 1 >= count}
            onClick={() => go(view.page + 1)}
            aria-label="Next page"
          >
            ›
          </Button>
          <Button
            variant="ghost"
            disabled={!state.capabilities.zoom}
            onClick={() => controller.setView({ fit: 'page' })}
          >
            Fit
          </Button>
          <Button
            variant="ghost"
            disabled={!state.capabilities.view}
            onClick={(event) => openTask('view', event.currentTarget)}
            aria-label="More PDF tools"
          >
            ⋯
          </Button>
        </div>
        <div
          className="pdf-pane"
          ref={pane}
          tabIndex={0}
          role="region"
          aria-label="PDF pages"
          onWheel={() => {
            scrollIntent.current = true;
          }}
          onTouchStart={() => {
            scrollIntent.current = true;
          }}
          onPointerDown={() => {
            savedSelection.current = null;
            setSelectedMatch(null);
            scrollIntent.current = true;
          }}
          onScroll={() => {
            if (scrollFrame.current !== null) return;
            scrollFrame.current = requestAnimationFrame(() => {
              scrollFrame.current = null;
              const top = pane.current?.[axis] ?? 0;
              setScrollTop(top);
              if (
                scrollIntent.current &&
                !single &&
                state.capabilities.navigate
              ) {
                const row = pageAtOffset(offsets, top + 1);
                const page = geometry.first(row);
                if (row !== geometry.group(view.page))
                  controller.navigate(page, 'scroll');
              }
            });
          }}
          onKeyDown={(event) => {
            if (
              event.target !== event.currentTarget ||
              !state.capabilities.navigate
            )
              return;
            if (
              ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', ' '].includes(
                event.key,
              )
            )
              scrollIntent.current = true;
            if (event.key === 'PageDown') {
              event.preventDefault();
              go(Math.min(count - 1, view.page + 1));
            }
            if (event.key === 'PageUp') {
              event.preventDefault();
              go(Math.max(0, view.page - 1));
            }
            if (event.key === 'Home') {
              event.preventDefault();
              go(0);
            }
            if (event.key === 'End') {
              event.preventDefault();
              go(count - 1);
            }
          }}
        >
          <div
            className="pdf-virtual-pages"
            style={{
              height: single
                ? (currentMetrics?.value.height ?? viewport.height)
                : geometry.height,
              width: single
                ? Math.max(viewport.width, currentMetrics?.value.width ?? 0)
                : geometry.width,
            }}
          >
            {rendered.map((index) => (
              <PdfPageCanvas
                key={index}
                controller={controller}
                index={index}
                current={index === view.page}
                label={labels[index] ?? ''}
                {...(single ? { top: 0 } : geometry.position(index))}
                view={view}
                width={pageWidth}
                height={viewport.height}
                reduced={state.reduced_cache}
                platform={platform}
                onMetrics={onMetrics}
                onReady={onReady}
              />
            ))}
          </div>
        </div>
        {(!currentReady || failure || state.error || state.reduced_cache) && (
          <div className="pdf-status" role="status">
            {!currentReady || failure || state.error ? status : ''}
            {state.reduced_cache && ' Reduced cache; thumbnails paused.'}
            {state.reduced_cache &&
              (!fits || tooMany) &&
              ' Showing one page to stay within this WebView’s scroll and page-work limits.'}
            {(state.state === 'loading' || preparation) && (
              <Button variant="secondary" onClick={cancel}>
                Cancel PDF
              </Button>
            )}
            {(state.state === 'failed' || state.state === 'cancelled') && (
              <Button
                variant="secondary"
                onClick={() => setRetry((value) => value + 1)}
              >
                Retry PDF
              </Button>
            )}
          </div>
        )}
        {task === 'markup' && pdfOrganizer && (
          <PdfMarkup
            key={session.revision}
            session={session}
            binding={pdfOrganizer}
            opener={opener.current}
            pane={pane}
            current={view.page}
            rotation={view.rotation}
            ready={currentReady}
            selection={anchor.current}
            go={go}
            close={() => setTask(null)}
          />
        )}
        {task === 'organize' && pdfOrganizer && (
          <PdfOrganizer
            binding={pdfOrganizer}
            labels={controller.state === state ? labels : []}
            current={view.page}
            controller={
              controller.state.capabilities.thumbnails ? controller : undefined
            }
            opener={opener.current}
            onClose={() => setTask(null)}
          />
        )}
        <TaskSurface
          open={task === 'view'}
          onOpenChange={(open) => {
            if (!open) setTask(null);
          }}
          title="PDF tools"
          opener={opener.current}
          className="pdf-tools"
        >
          {pdfOrganizer && (
            <Button variant="secondary" onClick={() => setTask('markup')}>
              Fill, sign and mark up
            </Button>
          )}
          {pdfOrganizer && (
            <Button variant="secondary" onClick={() => setTask('organize')}>
              Organize pages
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              setPresentation(beginPresentation());
              setTask(null);
            }}
          >
            Present fullscreen
          </Button>
          <p>
            Current zoom:{' '}
            {effectiveScale === null
              ? 'Loading'
              : String(Number((effectiveScale * 100).toFixed(2))) + '%'}
          </p>
          <div className="pdf-tool-actions">
            <Button
              variant="secondary"
              onClick={() => zoom(0.8)}
              disabled={
                !state.capabilities.zoom ||
                (effectiveScale !== null && effectiveScale <= 0.1)
              }
            >
              Zoom out
            </Button>
            <Button
              variant="secondary"
              onClick={() => zoom(1.25)}
              disabled={
                !state.capabilities.zoom ||
                (effectiveScale !== null && effectiveScale >= 8)
              }
            >
              Zoom in
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                controller.setView({
                  rotation: ((view.rotation + 90) % 360) as 0 | 90 | 180 | 270,
                })
              }
            >
              Rotate
            </Button>
          </div>
          <Field
            id="pdf-fit"
            label="Fit"
            control={
              <Select
                value={view.fit}
                onChange={(event) =>
                  controller.setView({
                    fit: event.target.value as typeof view.fit,
                  })
                }
              >
                <option value="page">Fit page</option>
                <option value="width">Fit width</option>
                <option value="custom">Custom zoom</option>
              </Select>
            }
          />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const value = Number(zoomDraft) / 100;
              if (value >= 0.1 && value <= 8)
                controller.setView({ fit: 'custom', zoom: value });
            }}
          >
            <Field
              id="pdf-zoom"
              label="Custom zoom percent (10–800)"
              control={
                <TextInput
                  type="number"
                  min="10"
                  max="800"
                  value={zoomDraft}
                  onChange={(event) => setZoomDraft(event.target.value)}
                />
              }
            />
            <Button type="submit">Apply zoom</Button>
          </form>
          <Field
            id="pdf-axis"
            label="Scroll direction"
            control={
              <Select
                value={view.axis ?? 'vertical'}
                disabled={view.layout === 'single'}
                onChange={(event) =>
                  controller.setView({
                    axis:
                      event.target.value === 'horizontal'
                        ? 'horizontal'
                        : 'vertical',
                  })
                }
              >
                <option value="vertical">Vertical</option>
                <option value="horizontal">Horizontal</option>
              </Select>
            }
          />
          <Field
            id="pdf-layout"
            label="Page layout"
            control={
              <Select
                value={view.layout}
                onChange={(event) =>
                  controller.setView({
                    layout: event.target.value as typeof view.layout,
                  })
                }
              >
                <option value="continuous">Continuous</option>
                <option value="single">Single page</option>
                <option value="spread">Facing pages</option>
                <option value="cover">Facing pages with separate cover</option>
              </Select>
            }
          />
          <div className="pdf-tool-actions">
            <Button
              variant="secondary"
              onClick={(event) =>
                navigationTools.current?.open('search', event.currentTarget)
              }
            >
              Search
            </Button>
            <Button
              variant="secondary"
              onClick={(event) =>
                navigationTools.current?.open('outline', event.currentTarget)
              }
            >
              Document details
            </Button>
            <Button
              variant="secondary"
              onClick={(event) =>
                navigationTools.current?.open('thumbnails', event.currentTarget)
              }
              disabled={!state.capabilities.thumbnails}
            >
              Thumbnails
            </Button>
            <Button
              variant="secondary"
              onClick={(event) =>
                navigationTools.current?.open('links', event.currentTarget)
              }
            >
              Page links
            </Button>
          </div>
          <Button
            variant="secondary"
            disabled={state.capabilities.print !== 'available'}
            onClick={(event) => printTools.current?.open(event.currentTarget)}
          >
            Print
          </Button>
          <Button
            variant="secondary"
            onClick={(event) =>
              callbacks.current.onOpenMetadata?.(event.currentTarget)
            }
          >
            File information
          </Button>
        </TaskSurface>
        <TaskSurface
          open={task === 'page'}
          onOpenChange={(open) => {
            if (!open) setTask(null);
          }}
          title="Go to PDF page"
          opener={opener.current}
          className="pdf-tools"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const page = Number(pageDraft);
              if (!/^\d+$/.test(pageDraft.trim()) || !go(page - 1)) {
                setPageError(
                  'Enter a page number from 1 to ' + String(count) + '.',
                );
                return;
              }
              setTask(null);
            }}
          >
            <Field
              id="pdf-page-number"
              label="Page number"
              error={pageError ?? undefined}
              control={
                <TextInput
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={count}
                  value={pageDraft}
                  onChange={(event) => setPageDraft(event.target.value)}
                />
              }
            />
            <Button type="submit">Go to page</Button>
          </form>
        </TaskSurface>
        <PdfPrintTools
          ref={printTools}
          controller={controller}
          session={session}
        />
        <PdfNavigationTools
          ref={navigationTools}
          session={session}
          onProperties={(target) => callbacks.current.onOpenMetadata?.(target)}
          controller={controller}
          state={state}
          externalLinkGateway={externalLinkGateway}
          onLabels={setLabels}
          onMatch={(match) => {
            savedSelection.current = null;
            setSelectedMatch(match);
            controller.navigate(match.page);
          }}
        />
        <TaskSurface
          open={state.state === 'password_required'}
          onOpenChange={(open) => {
            if (!open) {
              setPassword('');
              cancel();
            }
          }}
          title="PDF password"
          className="pdf-tools"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              controller.password(password);
              setPassword('');
            }}
          >
            <Field
              id="pdf-password"
              label="Password"
              error={
                state.error === 'incorrect_password'
                  ? 'The password was not accepted.'
                  : undefined
              }
              control={
                <TextInput
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              }
            />
            <Button type="submit">Open PDF</Button>
          </form>
        </TaskSurface>
      </div>
    );
  },
);
