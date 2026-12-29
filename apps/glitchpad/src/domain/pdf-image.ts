import { invoke } from '@tauri-apps/api/core';
import { pickerCancelled } from './android-authoring-gateway';
import type { NativeInvoke } from './android-restoration-gateway';
import type {
  AndroidSourceSummary,
  DesktopSourceSummary,
  ShellSession,
} from './contracts';
import { createImageSession } from './image-contract';
import { identifyImageSource, createImageGateway } from './image-gateway';
import { pdfPlatform } from './pdf-contract';
import { pdfEditLimit } from './pdf-save';
import type { Mark, Pixels } from './pdf-markup';

function surface(width: number, height: number, limit: number) {
  if (
    ![width, height].every(
      (n) => Number.isSafeInteger(n) && n > 0 && n <= 16384,
    ) ||
    width * height * 4 > limit
  )
    throw new Error('Image is too large for PDF editing.');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image rendering is unavailable.');
  return ctx;
}
function snapshot(ctx: CanvasRenderingContext2D): Pixels {
  const { width, height } = ctx.canvas;
  const rgba = new Uint8Array(
    ctx.getImageData(0, 0, width, height).data.buffer,
  );
  ctx.canvas.width = ctx.canvas.height = 0;
  return { width, height, rgba };
}
export function textAppearance(m: Mark, limit: number) {
  const [x, y, r, t] = m.rect;
  const ctx = surface(Math.ceil((r - x) * 2), Math.ceil((t - y) * 2), limit);
  ctx.scale(2, 2);
  ctx.font = m.size + 'px sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillStyle = m.color;
  const lines = m.text.split(/\r\n?|\n/);
  if (lines.length * m.size * 1.3 > t - y)
    throw new Error(
      'Increase the height or reduce the text size to fit all lines.',
    );
  for (const [i, line] of lines.entries()) {
    ctx.direction = /^[^A-Za-z]*[\u0590-\u08ff]/.test(line) ? 'rtl' : 'ltr';
    ctx.textAlign = 'start';
    if (ctx.measureText(line).width > r - x)
      throw new Error(
        'Increase the width or add a line break to fit the text.',
      );
    ctx.fillText(line, ctx.direction === 'rtl' ? r - x : 0, i * m.size * 1.3);
  }
  return snapshot(ctx);
}
export async function pickImage(
  session: ShellSession,
  signal: AbortSignal,
  call: NativeInvoke = invoke,
): Promise<Pixels | null> {
  if (signal.aborted) return null;
  let sources: (DesktopSourceSummary | AndroidSourceSummary)[] = [];
  try {
    sources = (await call('choose_pdf_imports', {
      image: true,
    })) as typeof sources;
    if (!sources.length || signal.aborted) return null;
    const source = sources[0];
    if (sources.length !== 1) throw new Error('Choose one image.');
    const codec = await identifyImageSource(
      call,
      source.source_id,
      source.external_revision,
    );
    if (!codec || !['png', 'jpeg', 'webp', 'tiff', 'bmp'].includes(codec))
      throw new Error('Unsupported raster.');
    const image = createImageSession(
      source.descriptor,
      source.source_id,
      source.external_revision,
      codec,
      'import',
    );
    const { preview } = await createImageGateway(call).render(image, signal);
    if (signal.aborted) return null;
    if (preview?.kind !== 'full' || preview.descriptor.family !== 'raster')
      throw new Error('Full raster required.');
    const { display_width: w, display_height: h } = preview.descriptor;
    const ctx = surface(w, h, pdfEditLimit(session));
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(preview.png_bytes)], { type: 'image/png' }),
    );
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Invalid image'));
        img.src = url;
      });
      if (signal.aborted) return null;
      if (img.naturalWidth !== w || img.naturalHeight !== h)
        throw new Error('Unexpected image dimensions');
      ctx.drawImage(img, 0, 0);
      return snapshot(ctx);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (error) {
    if (signal.aborted || pickerCancelled(error)) return null;
    throw new Error(
      'Could not import a full-size image. Check access, dimensions and format (PNG, JPEG, WebP, BMP or TIFF).',
      { cause: error },
    );
  } finally {
    const close =
      pdfPlatform(session) === 'android'
        ? 'close_android_source'
        : 'close_desktop_source';
    await Promise.all(
      sources.map((s) => call(close, { sourceId: s.source_id })),
    );
  }
}
