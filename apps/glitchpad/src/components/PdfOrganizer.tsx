import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button, Field, TextInput } from '../../../../brand/web/react/server';
import type { PdfController } from '../domain/pdf-controller';
import type { PdfOrganizerBinding } from '../domain/pdf-edits';
import { parsePdfPrintRange } from '../domain/pdf-print-gateway';
import { PdfThumbnail } from './PdfThumbnail';
import { TaskSurface } from './TaskSurface';
import './PdfOrganizer.css';

interface Props {
  binding: PdfOrganizerBinding;
  labels: readonly string[];
  current: number;
  controller?: PdfController;
  opener: HTMLElement | null;
  onClose: () => void;
}

const windowSize = 8;
const windowFor = (index: number) =>
  Math.floor(index / windowSize) * windowSize;

// Resolve the gap against the original order before taking out the selection.
function move(
  pages: readonly string[],
  selected: ReadonlySet<string>,
  gap: number,
) {
  const remaining = (id: string) => !selected.has(id);
  return [
    ...pages.slice(0, gap).filter(remaining),
    ...pages.filter((id) => selected.has(id)),
    ...pages.slice(gap).filter(remaining),
  ];
}

export function PdfOrganizer({
  binding,
  labels,
  current,
  controller,
  opener,
  onClose,
}: Props) {
  const { pages, busy, message, invoke } = binding;
  const status = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Insert and export start near the bottom of the compact drawer.
    if (busy || message) status.current?.scrollIntoView?.({ block: 'nearest' });
  }, [busy, message]);
  const [selected, setSelected] = useState(new Set<string>());
  const [range, setRange] = useState('');
  const [rangeError, setRangeError] = useState<string>();
  const [destination, setDestination] = useState('');
  const [start, setStart] = useState(windowFor(current));
  const first = Math.max(0, Math.min(start, windowFor(pages.length - 1)));
  const chosen = pages.filter((id) => selected.has(id));
  const gap = destination === '' ? pages.length : Number(destination);
  const invalid = !/^\d*$/.test(destination) || gap > pages.length;
  // Never apply a previous selection while its replacement awaits validation.
  const canUseSelection = !busy && chosen.length > 0 && !range.trim();
  const canChange = canUseSelection && chosen.length < pages.length;
  const different = (ids: string[]) => ids.some((id, i) => pages[i] !== id);
  const moved = canChange && !invalid ? move(pages, selected, gap) : [];
  const toggle = (id: string) => {
    setRange('');
    setRangeError(undefined);
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const drag = useRef<{
    x: number;
    y: number;
    pointerId: number;
    id: string;
    pages: readonly string[];
    moving: boolean;
  } | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const suppressClick = useRef(false);
  const dropPosition = (event: PointerEvent<HTMLButtonElement>) => {
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-pdf-position]');
    if (!target || !event.currentTarget.parentElement?.contains(target))
      return null;
    const rect = target.getBoundingClientRect();
    return (
      Number(target.dataset.pdfPosition) -
      (event.clientX < rect.left + rect.width / 2 ? 1 : 0)
    );
  };
  const clearDrag = () => {
    drag.current = null;
    setDrop(null);
  };

  return (
    <TaskSurface
      open
      title="Organize pages"
      className="pdf-tools pdf-organizer"
      opener={opener}
      onOpenChange={(open) => {
        if (open) return;
        if (busy) invoke({ op: 'cancel' });
        else onClose();
      }}
    >
      <div className="pdf-tool-actions">
        <Button
          variant="secondary"
          disabled={busy || !binding.canUndo}
          onClick={() => invoke({ op: 'undo' })}
        >
          Undo
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !binding.canRedo}
          onClick={() => invoke({ op: 'redo' })}
        >
          Redo
        </Button>
        <Button
          disabled={busy || !binding.canSave}
          onClick={() => invoke({ op: 'save' })}
        >
          Save
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !binding.canSaveAs}
          onClick={() => invoke({ op: 'saveAs' })}
        >
          Save As
        </Button>
      </div>
      <div ref={status}>
        <div role="status">
          {message && <p>{message}</p>}
          <p>
            {chosen.length} of {pages.length} pages selected.{' '}
            {chosen.length === 0 ? 'Select a page or drag to reorder.' : null}
          </p>
        </div>
        {busy && (
          <Button variant="secondary" onClick={() => invoke({ op: 'cancel' })}>
            Cancel operation
          </Button>
        )}
      </div>
      {pages.length > windowSize && (
        <div className="pdf-tool-actions">
          <Button
            variant="secondary"
            disabled={busy || first === 0}
            onClick={() => setStart(first - windowSize)}
          >
            Previous pages
          </Button>
          <Button
            variant="secondary"
            disabled={busy || first + windowSize >= pages.length}
            onClick={() => setStart(first + windowSize)}
          >
            More pages
          </Button>
        </div>
      )}
      <div
        className="pdf-organizer-pages"
        role="group"
        aria-label="Select or drag pages"
      >
        {pages.slice(first, first + windowSize).map((id, offset) => {
          const index = first + offset;
          const number = index + 1;
          const label = labels[index];
          const active = selected.has(id);
          return (
            <Button
              key={id}
              variant={active ? 'primary' : 'secondary'}
              disabled={busy}
              aria-label={'Page ' + String(number)}
              aria-pressed={active}
              aria-describedby={
                label ? 'pdf-label-' + String(number) : undefined
              }
              data-pdf-position={number}
              data-drop={
                drop === index
                  ? 'before'
                  : drop === number
                    ? 'after'
                    : undefined
              }
              onClick={(event) => {
                if (!event.detail || !suppressClick.current) toggle(id);
                suppressClick.current = false;
              }}
              onPointerDown={(event) => {
                if (event.button !== 0 || drag.current || range.trim()) return;
                suppressClick.current = false;
                event.currentTarget.setPointerCapture?.(event.pointerId);
                drag.current = {
                  x: event.clientX,
                  y: event.clientY,
                  pointerId: event.pointerId,
                  id,
                  pages,
                  moving: false,
                };
              }}
              onPointerMove={(event) => {
                const source = drag.current;
                if (!source || source.pointerId !== event.pointerId) return;
                const position = dropPosition(event);
                if (
                  Math.hypot(
                    event.clientX - source.x,
                    event.clientY - source.y,
                  ) > 8
                )
                  source.moving = true;
                if (source.moving) setDrop(position);
              }}
              onLostPointerCapture={clearDrag}
              onPointerCancel={clearDrag}
              onPointerUp={(event) => {
                const source = drag.current;
                clearDrag();
                if (
                  !source ||
                  source.pointerId !== event.pointerId ||
                  !source.moving
                )
                  return;
                suppressClick.current = true;
                const position = dropPosition(event);
                if (
                  position === null ||
                  busy ||
                  source.pages.length !== pages.length ||
                  source.pages.some((p, i) => p !== pages[i])
                )
                  return;
                const group = selected.has(source.id)
                  ? selected
                  : new Set([source.id]);
                const order = move(pages, group, position);
                if (different(order)) {
                  setSelected(group);
                  invoke({ op: 'arrange', pages: order });
                }
              }}
            >
              {controller && (
                <PdfThumbnail controller={controller} index={index} />
              )}
              <span>
                {active ? '✓ ' : ''}Page {number}
              </span>
              {label && <bdi id={'pdf-label-' + String(number)}>{label}</bdi>}
            </Button>
          );
        })}
      </div>
      <form
        className="pdf-organizer-range"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          try {
            const indices = parsePdfPrintRange(range, pages.length);
            setSelected(new Set(indices.map((i) => pages[i])));
            setStart(windowFor(indices[0]));
            setRange('');
            setRangeError(undefined);
          } catch {
            setRangeError(
              'Use page numbers from 1 to ' +
                String(pages.length) +
                ', in ascending ranges.',
            );
          }
        }}
      >
        <Field
          id="pdf-page-range"
          label="Page range"
          error={rangeError}
          control={
            <TextInput
              placeholder="1-3, 5 or all"
              value={range}
              disabled={busy}
              onChange={(event) => {
                setRange(event.target.value);
                setRangeError(undefined);
              }}
            />
          }
        />
        <div className="pdf-tool-actions">
          <Button
            type="submit"
            variant="secondary"
            disabled={busy || !range.trim()}
          >
            Select pages
          </Button>
          <Button
            variant="ghost"
            disabled={busy || (!chosen.length && !range)}
            onClick={() => {
              setSelected(new Set());
              setRange('');
              setRangeError(undefined);
            }}
          >
            Clear selection
          </Button>
        </div>
      </form>
      <Field
        id="pdf-insert-after"
        label="Insert after page"
        description="Use 0 for the start or leave blank for the end."
        error={invalid ? 'Enter 0 to ' + String(pages.length) + '.' : undefined}
        control={
          <TextInput
            inputMode="numeric"
            disabled={busy}
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
          />
        }
      />
      <div className="pdf-tool-actions">
        <Button
          variant="secondary"
          disabled={!different(moved)}
          onClick={() => invoke({ op: 'arrange', pages: moved })}
        >
          Move pages
        </Button>
        <Button
          variant="secondary"
          disabled={busy || invalid}
          onClick={() => invoke({ op: 'insert', before: pages[gap] ?? null })}
        >
          Insert PDFs
        </Button>
        <Button
          variant="secondary"
          disabled={!canUseSelection}
          onClick={() => invoke({ op: 'exportPages', pages: chosen })}
        >
          Export pages
        </Button>
        <Button
          variant="destructive"
          disabled={!canChange}
          onClick={() =>
            invoke({
              op: 'arrange',
              pages: pages.filter((id) => !selected.has(id)),
            })
          }
        >
          Remove pages
        </Button>
      </div>
    </TaskSurface>
  );
}
