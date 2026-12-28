import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, TextInput } from '../../../../brand/web/react/server';
import type { PdfNavigation, PdfPlatform } from '../domain/pdf-contract';
import type { PdfController } from '../domain/pdf-controller';
import { PdfPageCanvas } from './PdfPageCanvas';
import { TaskSurface } from './TaskSurface';

export function beginPresentation() {
  const root = document.documentElement;
  let owned = false,
    disposed = false;
  const release = () => {
    disposed = true;
    if (owned && document.fullscreenElement === root) {
      owned = false;
      void document.exitFullscreen().catch(() => undefined);
    }
  };
  const enter = async () => {
    if (document.fullscreenElement) return true;
    if (!root.requestFullscreen) return false;
    try {
      await root.requestFullscreen();
      owned = true;
      if (disposed) release();
      return true;
    } catch {
      return false;
    }
  };
  return { entered: enter(), release };
}

const noop = () => undefined;

export function PdfPresentation({
  controller,
  view,
  count,
  platform,
  opener,
  request,
  exit,
}: {
  controller: PdfController;
  view: PdfNavigation;
  count: number;
  platform: PdfPlatform;
  opener: HTMLElement | null;
  request: ReturnType<typeof beginPresentation>;
  exit: () => void;
}) {
  const [page, setPage] = useState(view.page);
  const [draft, setDraft] = useState(String(page + 1));
  const [windowed, setWindowed] = useState(false);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const leave = useRef(exit);
  leave.current = exit;
  const go = (n: number) => {
    if (!Number.isInteger(n) || n < 0 || n >= count) return;
    setPage(n);
    setDraft(String(n + 1));
  };
  useLayoutEffect(() => {
    if (!stage) return;
    const measure = () =>
      setSize({ width: stage.clientWidth, height: stage.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stage]);
  useEffect(() => {
    let active = true;
    const changed = () => {
      if (!document.fullscreenElement) leave.current();
    };
    const hidden = () => {
      if (document.hidden) leave.current();
    };
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('visibilitychange', hidden);
    void request.entered.then((ok) => {
      if (active) {
        setWindowed(!ok);
        if (ok) changed();
      }
    });
    return () => {
      active = false;
      document.removeEventListener('fullscreenchange', changed);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [request]);
  return (
    <TaskSurface
      open
      onOpenChange={(open) => {
        if (!open) exit();
      }}
      opener={opener}
      showClose={false}
      className="pdf-presentation"
      title="PDF presentation"
    >
      <div
        className="pdf-show"
        onKeyDown={(event) => {
          if (
            event.target instanceof HTMLInputElement ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
          )
            return;
          const targets: Record<string, number> = {
            ArrowLeft: page - 1,
            ArrowUp: page - 1,
            PageUp: page - 1,
            ArrowRight: page + 1,
            ArrowDown: page + 1,
            PageDown: page + 1,
            Home: 0,
            End: count - 1,
          };
          if (Object.prototype.hasOwnProperty.call(targets, event.key)) {
            event.preventDefault();
            go(targets[event.key]);
          }
        }}
      >
        <div className="pdf-stage" ref={setStage}>
          {size.width > 0 && size.height > 0 && (
            <PdfPageCanvas
              key={page}
              controller={controller}
              index={page}
              current
              label=""
              top="50%"
              view={{ ...view, page, layout: 'single', fit: 'page' }}
              width={size.width}
              height={size.height}
              reduced={controller.state.reduced_cache}
              platform={platform}
              onMetrics={noop}
              onReady={noop}
            />
          )}
        </div>
        <form
          className="pdf-tool-actions"
          onSubmit={(event) => {
            event.preventDefault();
            go(Number(draft) - 1);
          }}
        >
          <Button
            variant="secondary"
            type="button"
            disabled={!page}
            onClick={() => go(page - 1)}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            type="button"
            disabled={page + 1 >= count}
            onClick={() => go(page + 1)}
          >
            Next
          </Button>
          <TextInput
            aria-label="Presentation page"
            type="number"
            inputMode="numeric"
            min={1}
            max={count}
            required
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button variant="secondary" type="submit">
            Go
          </Button>
          <Button data-task-initial-focus type="button" onClick={exit}>
            Exit
          </Button>
          <span role="status">
            {windowed ? 'In window · ' : ''}Page {page + 1} of {count}
          </span>
        </form>
      </div>
    </TaskSurface>
  );
}
