import { useRef, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  pagePoint,
  pointBounds,
  reshape,
  viewPoint,
  type Mark,
  type Box,
} from '../domain/pdf-markup';

export interface SelectionAnchor {
  page: number;
  points: number[];
  rotation: number;
}
export function captureAnchor(
  pane: HTMLElement,
  rotation: number,
): SelectionAnchor | null {
  const sel = window.getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  const layer = range.startContainer.parentElement?.closest('.pdf-text-layer');
  if (
    !layer ||
    !pane.contains(layer) ||
    !layer.contains(range.endContainer) ||
    !range.getClientRects
  )
    return null;
  const { left, top, width, height } = layer
    .parentElement!.querySelector('canvas')!
    .getBoundingClientRect();
  if (!width || !height) return null;
  const points: number[] = [];
  const clip = (n: number) => Math.min(1, Math.max(0, n));
  const rects = range.getClientRects();
  if (rects.length > 1000) return null;
  for (const rect of Array.from(rects)) {
    if (!rect.width || !rect.height) continue;
    const x = clip((rect.left - left) / width),
      r = clip((rect.right - left) / width),
      y = clip((rect.top - top) / height),
      b = clip((rect.bottom - top) / height);
    if (x < r && y < b) points.push(x, y, r, y, x, b, r, b);
  }
  return points.length
    ? { page: Number(layer.parentElement!.dataset.pdfPage), points, rotation }
    : null;
}
interface Props {
  page: HTMLElement;
  box: Box;
  rotation: number;
  marks: Mark[];
  draft?: Mark;
  choose: (m: Mark) => void;
  place: (m: Mark) => void;
  cancel: () => void;
}
export function PdfMarkLayer({
  page,
  box,
  rotation,
  marks,
  draft,
  choose,
  place,
  cancel,
}: Props) {
  const active = useRef<{ id: number; points: number[] } | null>(null);
  const line = useRef<SVGPolylineElement>(null);
  const draw = draft?.kind === 'ink' || draft?.kind === 'marker';
  const coords = (e: PointerEvent) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    return pagePoint(
      box,
      rotation,
      Math.max(0, Math.min(1, (e.clientX - bounds.left) / bounds.width)),
      Math.max(0, Math.min(1, (e.clientY - bounds.top) / bounds.height)),
    );
  };
  function sample(e: PointerEvent) {
    const stroke = active.current;
    if (!stroke || stroke.id !== e.pointerId) return;
    if (stroke.points.length >= 200000) {
      active.current = null;
      cancel();
      return;
    }
    stroke.points.push(...coords(e));
    const rect = e.currentTarget.getBoundingClientRect();
    // Append one sample without reparsing the entire path on every pen event.
    const point = line.current?.ownerSVGElement?.createSVGPoint();
    if (point && line.current) {
      point.x = e.clientX - rect.left;
      point.y = e.clientY - rect.top;
      line.current.points.appendItem(point);
    }
  }
  const position = (m: Mark) => {
    const [x, y, r, t] = m.rect;
    const [a, b] = viewPoint(box, rotation, x, y),
      [c, d] = viewPoint(box, rotation, r, t);
    return {
      left: Math.min(a, c) * 100 + '%',
      top: Math.min(b, d) * 100 + '%',
      width: Math.abs(a - c) * 100 + '%',
      height: Math.abs(b - d) * 100 + '%',
    };
  };
  return createPortal(
    <div className="pdf-mark-layer">
      {!draft &&
        marks
          .slice(0, 200)
          .map((m) => (
            <button
              key={m.id}
              type="button"
              className="pdf-mark-target"
              style={position(m)}
              aria-label={'Edit ' + m.kind + ' ' + m.text.slice(0, 80)}
              onClick={() => choose(m)}
            />
          ))}
      {draft && (
        <>
          <div className="pdf-mark-outline" style={position(draft)} />
          <svg
            className="pdf-mark-gesture"
            aria-hidden="true"
            onPointerDown={(e) => {
              if (active.current || !e.isPrimary || e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              active.current = { id: e.pointerId, points: [] };
              line.current?.points.clear();
              sample(e);
            }}
            onPointerMove={(e) => {
              if (draw) sample(e);
            }}
            onPointerCancel={() => {
              active.current = null;
              cancel();
            }}
            onPointerUp={(e) => {
              const stroke = active.current;
              if (!stroke || stroke.id !== e.pointerId) return;
              sample(e);
              if (!active.current) return;
              active.current = null;
              if (draw) {
                place({
                  ...draft,
                  points: stroke.points,
                  rect: pointBounds(stroke.points, box, draft.size / 2),
                });
                return;
              }
              const [x, y, r, t] = draft.rect;
              const [px, py] = coords(e);
              const l = Math.max(
                box[0],
                Math.min(box[2] - (r - x), px - (r - x) / 2),
              );
              const low = Math.max(
                box[1],
                Math.min(box[3] - (t - y), py - (t - y) / 2),
              );
              place(reshape(draft, [l, low, l + r - x, low + t - y]));
            }}
          >
            {draw && (
              <polyline
                ref={line}
                stroke={draft.color}
                strokeWidth={
                  (draft.size * page.clientWidth) /
                  (rotation % 180 ? box[3] - box[1] : box[2] - box[0])
                }
                opacity={draft.opacity}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </>
      )}
    </div>,
    page,
  );
}
