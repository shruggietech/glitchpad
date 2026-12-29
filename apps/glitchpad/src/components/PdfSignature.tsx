import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Button,
  Field,
  TextInput,
  Select,
} from '../../../../brand/web/react/server';
import { encodePdfBytes } from '../domain/pdf-edits';
import { pickImage } from '../domain/pdf-image';
import type { Pixels } from '../domain/pdf-markup';
import type { ShellSession } from '../domain/contracts';

interface Asset {
  name: string;
  alt: string;
  width: number;
  height: number;
  rgba: string;
}
interface Library {
  version: 1;
  revision: number;
  entries: Asset[];
}
const collection = (update: Library | null) =>
  invoke<Library>('pdf_signatures', { update });

function show(canvas: HTMLCanvasElement, pixels: Pixels) {
  const { width, height, rgba } = pixels;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  image.data.set(rgba);
  ctx.putImageData(image, 0, 0);
}
function snapshot(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  return {
    width,
    height,
    rgba: new Uint8Array(
      canvas.getContext('2d')!.getImageData(0, 0, width, height).data.buffer,
    ),
  };
}
function boundedImage(pixels: Pixels) {
  const ratio = Math.min(1, 1024 / pixels.width, 512 / pixels.height);
  if (ratio === 1) return pixels;
  const src = document.createElement('canvas'),
    dest = document.createElement('canvas');
  show(src, pixels);
  dest.width = Math.max(1, Math.round(pixels.width * ratio));
  dest.height = Math.max(1, Math.round(pixels.height * ratio));
  dest.getContext('2d')!.drawImage(src, 0, 0, dest.width, dest.height);
  return snapshot(dest);
}
export function PdfSignature({
  session,
  place,
  locked,
}: {
  session: ShellSession;
  place: (p: Pixels, alt: string) => void;
  locked: boolean;
}) {
  const [library, setLibrary] = useState<Library>();
  const [selected, setSelected] = useState(-1);
  const [name, setName] = useState('');
  const [alt, setAlt] = useState('');
  const [typed, setTyped] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [offline, setOffline] = useState(false);
  const preview = useRef<HTMLCanvasElement>(null);
  const pen = useRef<number | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    request.current = abort;
    void collection(null).then(
      (data) => {
        if (!abort.signal.aborted) setLibrary(data);
      },
      () => {
        if (!abort.signal.aborted) setOffline(true);
      },
    );
    return () => abort.abort();
  }, []);
  function reset() {
    const c = preview.current!;
    c.width = 800;
    c.height = 240;
    pen.current = null;
    setDrawing(false);
    setTyped('');
    setMessage('');
  }
  function select(i: number) {
    reset();
    setSelected(i);
    const entry = library?.entries[i];
    setName(entry?.name ?? '');
    setAlt(entry?.alt ?? '');
    if (entry)
      show(preview.current!, {
        ...entry,
        rgba: Uint8Array.from(atob(entry.rgba), (c) => c.charCodeAt(0)),
      });
  }
  function type(value: string) {
    reset();
    setTyped(value);
    const ctx = preview.current!.getContext('2d')!;
    ctx.font = 'italic 112px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = /^[^A-Za-z]*[\u0590-\u08ff]/.test(value) ? 'rtl' : 'ltr';
    ctx.fillText(value, 400, 120, 740);
  }
  async function image() {
    const signal = request.current!.signal;
    setPending(true);
    try {
      const pixels = await pickImage(session, signal);
      if (!signal.aborted && pixels) {
        reset();
        show(preview.current!, boundedImage(pixels));
      }
    } catch {
      if (!signal.aborted)
        setMessage('Cannot open this image. Choose a supported local raster.');
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }
  function draw(e: PointerEvent<HTMLCanvasElement>) {
    if (!drawing || locked || pending) return;
    const c = e.currentTarget,
      ctx = c.getContext('2d')!,
      box = c.getBoundingClientRect();
    const x = ((e.clientX - box.left) * c.width) / box.width,
      y = ((e.clientY - box.top) * c.height) / box.height;
    if (e.type === 'pointerdown' && pen.current === null) {
      c.setPointerCapture(e.pointerId);
      pen.current = e.pointerId;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
    }
    if (pen.current !== e.pointerId) return;
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
  }
  async function act(action: 'place' | 'save' | 'delete') {
    const signal = request.current!.signal;
    const desc = alt.trim() || name.trim();
    const pixels = snapshot(preview.current!);
    if (
      action !== 'delete' &&
      (!desc || !pixels.rgba.some((n, i) => i % 4 === 3 && n > 0))
    ) {
      setMessage('Create a signature and enter a description or name.');
      return;
    }
    if (action === 'place') {
      place(pixels, desc);
      return;
    }
    if (!library) return;
    const entries = library.entries.slice();
    if (action === 'delete') entries.splice(selected, 1);
    else {
      if (!name.trim()) {
        setMessage('Enter a name for the library.');
        return;
      }
      const entry = {
        ...pixels,
        name: name.trim(),
        alt: desc,
        rgba: encodePdfBytes(pixels.rgba),
      };
      if (selected < 0) entries.push(entry);
      else entries[selected] = entry;
    }
    setPending(true);
    try {
      const result = await collection({ ...library, entries });
      if (signal.aborted) return;
      setLibrary(result);
      if (action === 'delete') {
        select(-1);
        setMessage('Deleted from this device. Placed copies are unchanged.');
      } else {
        setSelected(selected < 0 ? entries.length - 1 : selected);
        setMessage('Saved on this device.');
      }
    } catch {
      if (!signal.aborted)
        setMessage(
          'Could not update the library. Check space and size or reopen to refresh.',
        );
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }
  return (
    <fieldset disabled={locked || pending}>
      <legend>Visible signature</legend>
      <p>
        This adds artwork, without certificate verification. Only save to the
        library if you want to reuse it on this device.
      </p>
      {offline && (
        <p>Library unavailable. You can still place a one-time signature.</p>
      )}
      {library && (
        <Field
          id="signature-library"
          label="Saved on this device"
          control={
            <Select
              value={selected}
              onChange={(e) => select(Number(e.target.value))}
            >
              <option value="-1">New signature</option>
              {library.entries.map((entry, i) => (
                <option key={i} value={i}>
                  {entry.name}
                </option>
              ))}
            </Select>
          }
        />
      )}
      <Field
        id="signature-typed"
        label="Type signature"
        control={
          <TextInput
            dir="auto"
            value={typed}
            maxLength={128}
            onChange={(e) => type(e.target.value)}
          />
        }
      />
      <div className="pdf-tool-actions">
        <Button
          variant="secondary"
          onClick={() => {
            reset();
            setDrawing(true);
          }}
        >
          Draw signature
        </Button>
        <Button variant="secondary" onClick={() => void image()}>
          Import signature
        </Button>
        <Button variant="ghost" onClick={reset}>
          Clear preview
        </Button>
      </div>
      <canvas
        ref={preview}
        role="img"
        aria-label={drawing ? 'Draw signature here' : 'Signature preview'}
        className="pdf-signature"
        data-drawing={drawing}
        width={800}
        height={240}
        onPointerDown={draw}
        onPointerMove={draw}
        onPointerUp={() => {
          pen.current = null;
        }}
        onLostPointerCapture={() => {
          pen.current = null;
        }}
      />
      <Field
        id="signature-name"
        label="Library name"
        control={
          <TextInput
            dir="auto"
            value={name}
            maxLength={240}
            onChange={(e) => setName(e.target.value)}
          />
        }
      />
      <Field
        id="signature-alt"
        label="Alternative text (defaults to name)"
        control={
          <TextInput
            dir="auto"
            maxLength={240}
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
          />
        }
      />
      <div role="status">{pending ? 'Working…' : message}</div>
      <div className="pdf-tool-actions">
        <Button onClick={() => void act('place')}>Place signature</Button>
        {library && (
          <Button variant="secondary" onClick={() => void act('save')}>
            {selected < 0 ? 'Save to library' : 'Update saved signature'}
          </Button>
        )}
        {selected >= 0 && (
          <Button variant="destructive" onClick={() => void act('delete')}>
            Delete saved signature
          </Button>
        )}
      </div>
    </fieldset>
  );
}
