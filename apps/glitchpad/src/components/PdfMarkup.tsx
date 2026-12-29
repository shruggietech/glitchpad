import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Button,
  Field,
  Select,
  TextInput,
  Textarea,
} from '../../../../brand/web/react/server';
import type { ShellSession } from '../domain/contracts';
import type { PdfOrganizerBinding } from '../domain/pdf-edits';
import {
  inspectPdf,
  pagePoint,
  pointBounds,
  strokeBounds,
  reshape,
  type Mark,
  type Box,
  type MarkIndex,
  type Pixels,
} from '../domain/pdf-markup';
import { pickImage, textAppearance } from '../domain/pdf-image';
import { pdfEditLimit } from '../domain/pdf-save';
import { createRequestId } from '../domain/request-id';
import { PdfWriterError } from '../domain/pdf-writer';
import { PdfMarkLayer, type SelectionAnchor } from './PdfMarkLayer';
import { TaskSurface } from './TaskSurface';
import { PdfSignature } from './PdfSignature';
import { PdfFill } from './PdfFill';
import './PdfMarkup.css';

type Props = {
  session: ShellSession;
  binding: PdfOrganizerBinding;
  opener: HTMLElement | null;
  pane: RefObject<HTMLDivElement | null>;
  current: number;
  rotation: number;
  ready: boolean;
  selection: SelectionAnchor | null;
  go: (page: number) => void;
  close: () => void;
};
const labels = {
  text: 'Text',
  note: 'Note',
  ink: 'Drawing',
  marker: 'Freehand highlight',
  highlight: 'Highlight selection',
  image: 'Image',
  signature: 'Signature',
};
interface Draft {
  mark: Mark;
  target?: string;
  pixels?: Pixels;
  page: number;
}
function newDraft(
  kind: Mark['kind'],
  page: number,
  box: Box,
  points: number[] = [],
  pixels?: Pixels,
): Draft {
  const [x, y, r, t] = box;
  const width = Math.min(
    r - x,
    kind === 'note'
      ? 24
      : kind === 'image' || kind === 'signature'
        ? Math.min(
            (r - x) * 0.6,
            ((t - y) * 0.6 * pixels!.width) / pixels!.height,
          )
        : 210,
  );
  const height = Math.min(
    t - y,
    kind === 'note'
      ? 24
      : kind === 'image' || kind === 'signature'
        ? (width * pixels!.height) / pixels!.width
        : 64,
  );
  const left = (r + x - width) / 2,
    bottom = (y + t - height) / 2;
  const rect: Box = points.length
    ? pointBounds(points, box, 0)
    : [left, bottom, left + width, bottom + height];
  const high = kind === 'highlight' || kind === 'marker';
  const drawing = kind === 'ink' || kind === 'marker';
  const mark: Mark = {
    id: 'gp-' + createRequestId(),
    rect,
    kind,
    points: drawing
      ? [left + 8, bottom + height / 2, left + width - 8, bottom + height / 2]
      : kind === 'highlight'
        ? points
        : [],
    color: high ? '#ffcf24' : '#be3428',
    size: kind === 'text' ? 16 : kind === 'marker' ? 14 : 3,
    opacity: high ? 0.45 : 1,
    text: '',
    alt: 'unset',
  };
  return { mark, page, pixels };
}
function Geometry({ mark, update }: { mark: Mark; update: (m: Mark) => void }) {
  const [x, y, r, t] = mark.rect;
  return (
    <div className="pdf-mark-fields">
      {[x, y, r - x, t - y].map((v, i) => (
        <Field
          key={i}
          id={'mark-coord-' + i}
          label={['Left', 'Bottom', 'Width', 'Height'][i]}
          control={
            <TextInput
              type="number"
              step="any"
              required
              min={i > 1 ? 0.1 : undefined}
              defaultValue={Number(v.toFixed(2))}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                if (!Number.isFinite(n) || (i > 1 && n <= 0)) return;
                const rect: Box =
                  i === 0
                    ? [n, y, n + r - x, t]
                    : i === 1
                      ? [x, n, r, n + t - y]
                      : i === 2
                        ? [x, y, x + n, t]
                        : [x, y, r, y + n];
                update(reshape(mark, rect));
              }}
            />
          }
        />
      ))}
    </div>
  );
}
export function PdfMarkup({
  session,
  binding,
  opener,
  pane,
  current,
  rotation,
  ready,
  selection,
  go,
  close,
}: Props) {
  const [index, setIndex] = useState<MarkIndex>();
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [mode, setMode] = useState<'menu' | 'place' | 'review'>('menu');
  const [picking, setPicking] = useState(false);
  const [offset, setOffset] = useState(0);
  const [tool, setTool] = useState<'signature' | 'form'>();
  const [notes, setNotes] = useState(false);
  const request = useRef<AbortController | null>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  const source = useRef(session);
  useEffect(() => {
    const abort = new AbortController();
    request.current = abort;
    void inspectPdf(source.current, abort.signal).then(
      (info) => {
        if (!abort.signal.aborted) setIndex(info);
      },
      (e) => {
        if (!abort.signal.aborted)
          setError(
            e instanceof PdfWriterError
              ? e.message
              : 'Cannot inspect this PDF for editing. Check file access and editing limits.',
          );
      },
    );
    return () => abort.abort();
  }, []);
  const { busy, invoke } = binding;
  const locked = busy || picking;
  const currentPage = index?.pages[current];
  const page = ready
    ? pane.current?.querySelector<HTMLElement>(
        '.pdf-page[data-pdf-page="' + current + '"]',
      )
    : null;
  const marks = index?.marks ?? [];
  const list = notes
    ? marks.filter(
        (m) =>
          m.kind === 'note' ||
          (m.text &&
            m.kind !== 'signature' &&
            m.kind !== 'image' &&
            m.kind !== 'text'),
      )
    : marks;
  const selected =
    selection && selection.page === current && currentPage
      ? selection.points.flatMap((u, i) =>
          i % 2
            ? []
            : pagePoint(
                currentPage.box,
                (currentPage.rotation + selection.rotation) % 360,
                u,
                selection.points[i + 1],
              ),
        )
      : [];
  const m = draft?.mark;
  const update = (mark: Mark) => {
    if (draft) setDraft({ ...draft, mark });
    setError('');
  };
  const choose = (mark: Mark, pageIndex: number) => {
    setDraft({ page: pageIndex, target: mark.id, mark });
    setError('');
    setMode('menu');
    if (current !== pageIndex) go(pageIndex);
  };
  function start(kind: Mark['kind'], pixels?: Pixels) {
    if (!currentPage) return;
    const next = newDraft(
      kind,
      current,
      currentPage.box,
      kind === 'highlight' || kind === 'note' ? selected : [],
      pixels,
    );
    setDraft(next);
    setError('');
    if (kind === 'marker' || kind === 'ink') setMode('place');
  }
  async function image() {
    const signal = request.current!.signal;
    setPicking(true);
    setError('');
    try {
      const pixels = await pickImage(session, signal);
      if (pixels && !signal.aborted) start('image', pixels);
    } catch (e) {
      if (!signal.aborted)
        setError(e instanceof Error ? e.message : 'Cannot add this image.');
    } finally {
      if (!signal.aborted) setPicking(false);
    }
  }
  function apply() {
    if (!draft || !m || !index) return;
    for (const field of fields.current?.querySelectorAll<HTMLInputElement>(
      'input[type=number]',
    ) ?? [])
      if (!field.reportValidity()) return;
    const [x, y, r, t] = m.rect,
      box = index.pages[draft.page].box;
    if (
      x < box[0] ||
      y < box[1] ||
      r > box[2] ||
      t > box[3] ||
      r - x < 0.1 ||
      t - y < 0.1
    ) {
      setError('Keep the entire object inside the page.');
      return;
    }
    if (
      (m.kind === 'note' || m.kind === 'text' || m.alt === 'described') &&
      !m.text.trim()
    ) {
      setError('Enter non-empty text.');
      return;
    }
    try {
      const pixels =
        m.kind === 'text'
          ? textAppearance(m, pdfEditLimit(session))
          : draft.pixels;
      setError('');
      invoke({
        op: 'mark',
        page: draft.page,
        target: draft.target,
        value: strokeBounds(m, box),
        pixels,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cannot prepare this edit.');
    }
  }
  function dismiss() {
    if (busy) invoke({ op: 'cancel' });
    else if (draft) {
      setDraft(undefined);
      setError('');
      setMode('menu');
    } else if (tool) setTool(undefined);
    else close();
  }
  if (mode !== 'menu' && currentPage && (!draft || draft.page === current)) {
    const placing = mode === 'place' && draft?.page === current;
    return (
      <>
        <div className="pdf-mark-strip pdf-tools">
          <span role="status">
            {placing
              ? m?.kind === 'ink' || m?.kind === 'marker'
                ? 'Draw on the page.'
                : 'Tap the page to position the center.'
              : 'Select a marked area or open the list.'}
          </span>
          <Button variant="secondary" onClick={() => setMode('menu')}>
            {placing ? 'Use fields' : 'Markup list'}
          </Button>
          <Button variant="ghost" onClick={dismiss}>
            {placing ? 'Cancel' : 'Done'}
          </Button>
        </div>
        {page && (
          <PdfMarkLayer
            key={current + '-' + rotation}
            page={page}
            box={currentPage.box}
            rotation={(currentPage.rotation + rotation) % 360}
            marks={marks.filter((item) => item.page === current)}
            draft={placing ? m : undefined}
            choose={(mark) => choose(mark, current)}
            place={(mark) => {
              update(mark);
              setMode('menu');
            }}
            cancel={dismiss}
          />
        )}
      </>
    );
  }
  return (
    <TaskSurface
      open
      title="Fill, sign and mark up"
      className="pdf-tools pdf-markup"
      opener={opener}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <div role="status">
        {error ||
          (picking ? 'Opening local image…' : '') ||
          binding.message ||
          (!index ? 'Reading PDF annotations…' : 'Page ' + (current + 1))}
      </div>
      {busy && (
        <Button variant="secondary" onClick={() => invoke({ op: 'cancel' })}>
          Cancel operation
        </Button>
      )}
      {index && !m && tool && (
        <>
          <Button
            variant="ghost"
            disabled={locked}
            onClick={() => setTool(undefined)}
          >
            Back to markup
          </Button>
          {tool === 'signature' ? (
            <PdfSignature
              session={session}
              locked={locked || !ready}
              place={(pixels, alt) => {
                if (!currentPage) return;
                const next = newDraft(
                  'signature',
                  current,
                  currentPage.box,
                  [],
                  pixels,
                );
                next.mark.alt = 'described';
                next.mark.text = alt;
                setDraft(next);
                setTool(undefined);
                setError('');
              }}
            />
          ) : (
            <PdfFill
              limit={pdfEditLimit(session)}
              fields={index.fields}
              apply={invoke}
              locked={locked}
            />
          )}
        </>
      )}
      {index && !m && !tool && (
        <>
          <div className="pdf-tool-actions">
            {!!index.fields?.length && (
              <Button
                variant="secondary"
                disabled={locked}
                onClick={() => setTool('form')}
              >
                Fill form
              </Button>
            )}
            {(Object.keys(labels) as Mark['kind'][]).map((kind) => (
              <Button
                key={kind}
                variant="secondary"
                disabled={
                  locked || !ready || (kind === 'highlight' && !selected.length)
                }
                onClick={() =>
                  kind === 'signature'
                    ? setTool('signature')
                    : kind === 'image'
                      ? void image()
                      : start(kind)
                }
              >
                {labels[kind]}
              </Button>
            ))}
          </div>
          <p>
            {selected.length
              ? 'The selected text will anchor a highlight or note.'
              : 'Select text on one page before opening tools to highlight or attach a note.'}
          </p>
          <div className="pdf-tool-actions">
            <Button
              variant="secondary"
              disabled={locked || !binding.canUndo}
              onClick={() => invoke({ op: 'undo' })}
            >
              Undo
            </Button>
            <Button
              variant="secondary"
              disabled={locked || !binding.canRedo}
              onClick={() => invoke({ op: 'redo' })}
            >
              Redo
            </Button>
            <Button
              disabled={locked || !binding.canSave}
              onClick={() => invoke({ op: 'save' })}
            >
              Save
            </Button>
            <Button
              variant="secondary"
              disabled={locked || !binding.canSaveAs}
              onClick={() => invoke({ op: 'saveAs' })}
            >
              Save As
            </Button>
          </div>
          <div className="pdf-tool-actions">
            <Button
              variant="secondary"
              disabled={locked}
              onClick={() => setMode('review')}
            >
              Page markers
            </Button>
            <Button
              variant="ghost"
              aria-pressed={notes}
              onClick={() => {
                setNotes(!notes);
                setOffset(0);
              }}
            >
              Notes only
            </Button>
          </div>
          <div
            className="pdf-mark-list"
            role="group"
            aria-label="Saved marks and notes"
          >
            {list.slice(offset, offset + 20).map((item) => (
              <Button
                key={item.page + item.id}
                variant="secondary"
                disabled={locked}
                onClick={() => choose(item, item.page)}
              >
                Page {item.page + 1} · {labels[item.kind]}{' '}
                <bdi>{item.text.slice(0, 100)}</bdi>
              </Button>
            ))}
            {!list.length && (
              <p>{notes ? 'No notes.' : 'No editable marks.'}</p>
            )}
          </div>
          {offset > 0 && (
            <Button variant="ghost" onClick={() => setOffset(offset - 20)}>
              Previous marks
            </Button>
          )}
          {offset + 20 < list.length && (
            <Button variant="ghost" onClick={() => setOffset(offset + 20)}>
              More marks
            </Button>
          )}
          {!!index.foreign && (
            <p>Other PDF annotations are preserved as read-only.</p>
          )}
        </>
      )}
      {m && draft && (
        <fieldset ref={fields} disabled={locked}>
          <legend>
            {labels[m.kind]} · Page {draft.page + 1}
          </legend>
          {m.kind === 'image' && (
            <Field
              id="mark-alt"
              label="Image description"
              control={
                <Select
                  value={m.alt}
                  onChange={(e) =>
                    update({
                      ...m,
                      alt: e.target.value as Mark['alt'],
                      text: '',
                    })
                  }
                >
                  <option value="unset">Unset</option>
                  <option value="described">Described</option>
                  <option value="decorative">Decorative</option>
                </Select>
              }
            />
          )}
          {(m.kind !== 'image' || m.alt === 'described') && (
            <Field
              id="mark-text"
              label={
                m.kind === 'image' || m.kind === 'signature'
                  ? 'Alternative text'
                  : m.kind === 'text'
                    ? 'Text'
                    : m.kind === 'note'
                      ? 'Note'
                      : 'Anchored comment (optional)'
              }
              control={
                <Textarea
                  dir="auto"
                  maxLength={16384}
                  rows={3}
                  value={m.text}
                  onChange={(e) => update({ ...m, text: e.target.value })}
                />
              }
            />
          )}
          <div className="pdf-mark-fields">
            {m.kind !== 'image' && m.kind !== 'signature' && (
              <Field
                id="mark-color"
                label="Color"
                control={
                  <TextInput
                    type="color"
                    value={m.color}
                    onChange={(e) => update({ ...m, color: e.target.value })}
                  />
                }
              />
            )}
            {['ink', 'marker', 'text'].includes(m.kind) && (
              <Field
                id="mark-size"
                label={m.kind === 'text' ? 'Font size' : 'Thickness'}
                control={
                  <TextInput
                    type="number"
                    min={1}
                    max={144}
                    value={m.size}
                    onChange={(e) =>
                      update(
                        strokeBounds(
                          {
                            ...m,
                            size: Math.min(
                              144,
                              Math.max(1, Number(e.target.value)),
                            ),
                          },
                          index!.pages[draft.page].box,
                        ),
                      )
                    }
                  />
                }
              />
            )}
            <Field
              id="mark-opacity"
              label={'Opacity ' + Math.round(m.opacity * 100) + '%'}
              control={
                <TextInput
                  type="range"
                  min={1}
                  max={100}
                  value={Math.round(m.opacity * 100)}
                  onChange={(e) =>
                    update({ ...m, opacity: Number(e.target.value) / 100 })
                  }
                />
              }
            />
          </div>
          <p>Position and dimensions in PDF units</p>
          <Geometry
            key={m.kind === 'text' ? 'text' : m.size}
            mark={m}
            update={update}
          />
          <div className="pdf-tool-actions">
            <Button onClick={apply}>Apply</Button>
            <Button
              variant="secondary"
              disabled={!ready || draft.page !== current}
              onClick={() => setMode('place')}
            >
              {m.kind === 'ink' || m.kind === 'marker'
                ? 'Redraw'
                : 'Place on page'}
            </Button>
            <Button variant="ghost" onClick={dismiss}>
              Cancel
            </Button>
            {draft.target && (
              <Button
                variant="destructive"
                onClick={() =>
                  invoke({ op: 'mark', page: draft.page, target: draft.target })
                }
              >
                Delete
              </Button>
            )}
          </div>
        </fieldset>
      )}
    </TaskSurface>
  );
}
