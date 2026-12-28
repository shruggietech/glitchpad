import type { PdfNavigation } from './pdf-contract';

/** Content geometry, independent of product chrome spacing. */
export function pageOffsets(
  count: number,
  estimate: number,
  measured: ReadonlyMap<number, number>,
): number[] {
  const result = [0];
  for (let index = 0; index < count; index++)
    result.push(result[index] + (measured.get(index) ?? estimate) + 8);
  return result;
}
export function pageAtOffset(
  offsets: readonly number[],
  offset: number,
): number {
  let low = 0,
    high = offsets.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high + 1) / 2);
    if (offsets[middle] <= offset) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, Math.min(offsets.length - 2, low));
}
export function continuousFits(
  offsets: readonly number[],
  maximum: number,
): boolean {
  return offsets[offsets.length - 1] <= maximum;
}
export function measurePdfScrollCeiling(document: Document): number {
  const probe = document.createElement('div');
  const content = document.createElement('div');
  probe.style.cssText =
    'position:absolute;visibility:hidden;pointer-events:none;width:1px;height:1px;overflow:auto;';
  content.style.height = '1000000000px';
  probe.append(content);
  document.body.append(probe);
  content.style.width = '1000000000px';
  const maximum = Math.min(probe.scrollHeight, probe.scrollWidth);
  probe.remove();
  return maximum > 1024 ? maximum - 64 : 8_000_000;
}

/** Preserve a page and its in-page pixel position as estimated heights become measured. */
export function anchoredPdfOffset(
  previous: readonly number[],
  next: readonly number[],
  top: number,
  requestedPage?: number,
): number {
  if (previous.length < 2 || next.length < 2) return 0;
  const page = Math.max(
    0,
    Math.min(
      next.length - 2,
      previous.length - 2,
      requestedPage ?? pageAtOffset(previous, top),
    ),
  );
  const inside = Math.max(
    0,
    Math.min(top - previous[page], next[page + 1] - next[page] - 1),
  );
  return next[page] + inside;
}

interface Size {
  width: number;
  height: number;
}
const gap = 8;
export function pdfPageWidth(layout: PdfNavigation['layout'], width: number) {
  return layout === 'spread' || layout === 'cover'
    ? Math.floor((width - gap) / 2)
    : width;
}

/** Virtualize whole spreads. Unknown sheets use a stable viewport estimate. */
export function pdfGeometry(
  count: number,
  layout: PdfNavigation['layout'],
  horizontal: boolean,
  viewport: Size,
  measured: ReadonlyMap<number, Size>,
) {
  const cover = layout === 'cover' ? 1 : 0;
  const stride = layout === 'spread' || cover ? 2 : 1;
  const group = (page: number) =>
    page < cover ? 0 : cover + Math.floor((page - cover) / stride);
  const first = (row: number) =>
    row < cover ? 0 : cover + (row - cover) * stride;
  const total = count ? group(count - 1) + 1 : 0;
  const estimate = pdfPageWidth(layout, viewport.width);
  const offsets = [0];
  const widths: number[] = [];
  let width = viewport.width,
    height = viewport.height;
  const pageWidth = (page: number) => measured.get(page)?.width ?? estimate;
  for (let i = 0; i < total; i++) {
    let w = 0,
      h = 0;
    for (let page = first(i); page < Math.min(count, first(i + 1)); page++) {
      w += (w ? gap : 0) + pageWidth(page);
      h = Math.max(h, measured.get(page)?.height ?? viewport.height);
    }
    widths.push(w);
    width = Math.max(width, w);
    height = Math.max(height, h);
    offsets.push(
      offsets[i] + (horizontal ? Math.max(w, viewport.width) : h) + gap,
    );
  }
  return {
    group,
    first,
    offsets,
    width: horizontal ? offsets[total] : width,
    height: horizontal ? height : offsets[total],
    position(page: number) {
      const row = group(page);
      const space = horizontal ? Math.max(viewport.width, widths[row]) : width;
      const left =
        (horizontal ? offsets[row] : 0) +
        (space - widths[row]) / 2 +
        (page === first(row) ? 0 : pageWidth(first(row)) + gap);
      return { left, top: horizontal ? 0 : offsets[row] };
    },
    window(offset: number, length: number, reduced: boolean) {
      const start = pageAtOffset(offsets, offset);
      const end = pageAtOffset(offsets, offset + length);
      const ahead = reduced ? 0 : 1;
      return {
        start: first(Math.max(0, start - ahead)),
        end: Math.min(count, first(end + 1 + ahead)) - 1,
        overflow: Math.min(count, first(end + 1)) - first(start) > 16,
      };
    },
  };
}
