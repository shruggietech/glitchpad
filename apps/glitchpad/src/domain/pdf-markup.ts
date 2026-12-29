import type { ShellSession } from './contracts';
import { currentPdf } from './pdf-edits';
import { pdfEditLimit, pdfSaveLimit, readPdfBytes } from './pdf-save';
import { writePdfPages } from './pdf-writer';

export type Box = [number, number, number, number];
export interface Mark {
  id: string;
  kind:
    'text' | 'note' | 'ink' | 'highlight' | 'marker' | 'image' | 'signature';
  rect: Box;
  text: string;
  color: string;
  size: number;
  opacity: number;
  points: number[];
  alt: 'unset' | 'described' | 'decorative';
}
export interface Pixels {
  width: number;
  height: number;
  rgba: Uint8Array;
}
export interface PdfField {
  id: string;
  label: string;
  kind: 'text' | 'choice' | 'check' | 'radio' | 'unsupported';
  value: string;
  options: { value: string; label: string }[];
  readOnly: boolean;
  maxLength: number;
  multiline: boolean;
  sizes: [number, number][];
}
export type FieldEdit = {
  op: 'field';
  id: string;
  value: string;
  appearances?: Pixels[];
};
export interface MarkIndex {
  fields: PdfField[];
  marks: (Mark & { page: number })[];
  pages: { box: Box; rotation: number }[];
  foreign: number;
}
export type MarkEdit = {
  op: 'mark';
  page: number;
  target?: string;
  value?: Mark;
  pixels?: Pixels;
};

export async function inspectPdf(session: ShellSession, signal: AbortSignal) {
  const limit = pdfEditLimit(session);
  const source = session.pdf_edits
    ? currentPdf(session.pdf_edits).bytes
    : await readPdfBytes(session, limit, signal);
  const { index } = await writePdfPages({
    source,
    command: { op: 'inspect' },
    android: limit < pdfSaveLimit,
    signal,
  });
  if (!index || index.pages.length !== session.pdf_document?.page_count)
    throw new Error('source_changed');
  return index;
}

// Work in unrotated PDF coordinates. DOM fractions are relative to the visible crop box.
export function pagePoint(
  [x, y, r, t]: Box,
  rotation: number,
  u: number,
  v: number,
): [number, number] {
  const [a, b] =
    rotation === 90
      ? [v, u]
      : rotation === 180
        ? [1 - u, v]
        : rotation === 270
          ? [1 - v, 1 - u]
          : [u, 1 - v];
  return [x + a * (r - x), y + b * (t - y)];
}
export function viewPoint(
  [x, y, r, t]: Box,
  rotation: number,
  px: number,
  py: number,
) {
  const a = (px - x) / (r - x),
    b = (py - y) / (t - y);
  return rotation === 90
    ? [b, a]
    : rotation === 180
      ? [1 - a, b]
      : rotation === 270
        ? [1 - b, 1 - a]
        : [a, 1 - b];
}
export function reshape(mark: Mark, rect: Box): Mark {
  const old = mark.rect;
  return {
    ...mark,
    rect,
    points: mark.points.map((n, i) => {
      const j = i % 2;
      return (
        rect[j] +
        ((n - old[j]) / (old[j + 2] - old[j])) * (rect[j + 2] - rect[j])
      );
    }),
  };
}
export function pointBounds(points: number[], box: Box, padding: number): Box {
  const result: Box = [box[2], box[3], box[0], box[1]];
  for (let i = 0; i < points.length; i += 2) {
    for (let j = 0; j < 2; j++) {
      result[j] = Math.max(
        box[j],
        Math.min(result[j], points[i + j] - padding),
      );
      result[j + 2] = Math.min(
        box[j + 2],
        Math.max(result[j + 2], points[i + j] + padding),
      );
    }
  }
  return result;
}

// The annotation rectangle is also the clipping box of its saved appearance.
// Keep the centerline fixed and let only the page crop trim the round caps.
export function strokeBounds(mark: Mark, box: Box): Mark {
  if (mark.kind !== 'ink' && mark.kind !== 'marker') return mark;
  return { ...mark, rect: pointBounds(mark.points, box, mark.size / 2) };
}
