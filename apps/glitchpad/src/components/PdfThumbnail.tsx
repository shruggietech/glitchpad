import { useEffect, useRef, useState } from 'react';
import type { PdfController, PdfPageSurface } from '../domain/pdf-controller';

export function PdfThumbnail({
  controller,
  index,
}: {
  controller: PdfController;
  index: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setError(false);
    let surface: PdfPageSurface | null = null;
    const work = async () => {
      const size = await controller.pageSize(index, 0);
      if (abort.signal.aborted) return;
      const result = await controller.renderPage(
        index,
        canvas.current!,
        document.createElement('div'),
        Math.min(96 / size.width, 128 / size.height),
        0,
        abort.signal,
        false,
      );
      if (abort.signal.aborted) result.dispose();
      else surface = result;
    };
    void work().catch(() => {
      if (!abort.signal.aborted) setError(true);
    });
    return () => {
      abort.abort();
      surface?.dispose();
    };
  }, [controller, index]);
  return (
    <>
      <canvas ref={canvas} aria-hidden="true" hidden={error} />
      {error && <span>Preview unavailable</span>}
    </>
  );
}
