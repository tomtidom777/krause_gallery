import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlipHorizontal2,
  Loader2,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CoverCrop } from '@/lib/api';
import { toFetchable } from '@/lib/downloads';

/** The public gallery card (GalleryCard in Portal.tsx) shows covers at 4:5. */
/** Default frame: the public gallery card (GalleryCard in Portal.tsx) is 4:5. */
const COVER_ASPECT = 4 / 5;
const MAX_OUT_W = 1200;
const MIN_OUT_W = 480;
const MAX_ZOOM = 5;

const DEFAULT_CROP: CoverCrop = {
  cx: 0.5,
  cy: 0.5,
  zoom: 1,
  rotation: 0,
  flipX: false,
  brightness: 1,
  contrast: 1,
  saturation: 1,
};

/** Width/height of the image after the quarter-turn rotation. */
function rotatedSize(img: HTMLImageElement, rotation: number) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  return rotation % 2 ? { rw: h, rh: w } : { rw: w, rh: h };
}

/** Scale (output px per rotated-source px) for a frame of outW x outH. */
function scaleFor(img: HTMLImageElement, crop: CoverCrop, outW: number, outH: number) {
  const { rw, rh } = rotatedSize(img, crop.rotation);
  return Math.max(outW / rw, outH / rh) * crop.zoom;
}

/** Keep zoom in range and the frame fully inside the image. */
function clampCrop(img: HTMLImageElement, crop: CoverCrop, aspect: number): CoverCrop {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, crop.zoom));
  const next = { ...crop, zoom };
  const { rw, rh } = rotatedSize(img, next.rotation);
  // Visible part of the image, as a fraction of its size (frame 4x5 units).
  // Frame in units of aspect x 1.
  const s = scaleFor(img, next, aspect, 1);
  const halfW = aspect / s / rw / 2;
  const halfH = 1 / s / rh / 2;
  const clamp = (v: number, half: number) => (half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, v)));
  return { ...next, cx: clamp(next.cx, halfW), cy: clamp(next.cy, halfH) };
}

/**
 * Draw the crop into a context of outW x outH. cx/cy are in the coordinates
 * of the image as displayed (after rotation and flip), so panning, rotating
 * and flipping all behave the way they look.
 */
function drawCrop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  crop: CoverCrop,
  outW: number,
  outH: number,
) {
  const { rw, rh } = rotatedSize(img, crop.rotation);
  const s = scaleFor(img, crop, outW, outH);
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(outW / 2, outH / 2);
  ctx.scale(s, s);
  ctx.translate(rw / 2 - crop.cx * rw, rh / 2 - crop.cy * rh);
  ctx.scale(crop.flipX ? -1 : 1, 1);
  ctx.rotate((crop.rotation * Math.PI) / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.restore();
}

function filterString(crop: CoverCrop) {
  return `brightness(${crop.brightness}) contrast(${crop.contrast}) saturate(${crop.saturation})`;
}

const isNeutral = (crop: CoverCrop) =>
  crop.brightness === 1 && crop.contrast === 1 && crop.saturation === 1;

/**
 * Pixel fallback for browsers without CanvasRenderingContext2D.filter (Safari
 * before 18) -- same formulas as the CSS filter functions, in the same order.
 */
function applyFiltersManually(ctx: CanvasRenderingContext2D, w: number, h: number, crop: CoverCrop) {
  const data = ctx.getImageData(0, 0, w, h);
  const d = data.data;
  const b = crop.brightness;
  const c = crop.contrast;
  const s = crop.saturation;
  // CSS saturate() matrix.
  const m = [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ];
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let i = 0; i < d.length; i += 4) {
    let r = clamp(d[i] * b);
    let g = clamp(d[i + 1] * b);
    let bl = clamp(d[i + 2] * b);
    r = clamp((r - 127.5) * c + 127.5);
    g = clamp((g - 127.5) * c + 127.5);
    bl = clamp((bl - 127.5) * c + 127.5);
    d[i] = clamp(m[0] * r + m[1] * g + m[2] * bl);
    d[i + 1] = clamp(m[3] * r + m[4] * g + m[5] * bl);
    d[i + 2] = clamp(m[6] * r + m[7] * g + m[8] * bl);
  }
  ctx.putImageData(data, 0, 0);
}

/** Render the final cover as a JPEG (max 1200 x 1500). */
async function renderCover(img: HTMLImageElement, crop: CoverCrop, aspect: number): Promise<Blob> {
  const { rw, rh } = rotatedSize(img, crop.rotation);
  // Width of the cropped region in source pixels -- don't blow a small
  // source up beyond what it has, nor render a huge one at full size.
  const cropW = Math.min(rw, rh * aspect) / crop.zoom;
  // Landscape (video posters) may be wider than portrait covers.
  const maxW = aspect > 1 ? 1920 : MAX_OUT_W;
  const outW = Math.round(Math.min(maxW, Math.max(MIN_OUT_W, cropW)));
  const outH = Math.round(outW / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas wird von diesem Browser nicht unterstützt.');
  const nativeFilter = typeof (ctx as { filter?: unknown }).filter === 'string';
  if (nativeFilter && !isNeutral(crop)) ctx.filter = filterString(crop);
  drawCrop(ctx, img, crop, outW, outH);
  if (!nativeFilter && !isNeutral(crop)) applyFiltersManually(ctx, outW, outH, crop);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Bild konnte nicht erzeugt werden.'))),
      'image/jpeg',
      0.9,
    ),
  );
}

/**
 * Crop & edit a gallery cover to the exact 4:5 format of the public gallery
 * card: drag to move, zoom (slider, wheel, pinch), rotate, mirror, plus
 * brightness / contrast / saturation. Works on the original, so the crop
 * can be reopened and changed later without losing quality.
 */
export function CoverCropEditor({
  src,
  initialCrop,
  name,
  meta,
  onCancel,
  onConfirm,
  onSkip,
  skipLabel = 'Ohne Zuschnitt übernehmen',
  aspect = COVER_ASPECT,
  heading = 'Titelbild zuschneiden & bearbeiten',
  hint = 'Format 4:5 — genau so, wie die Galerie-Kachel auf der Website es zeigt.',
  captionPreview = true,
}: {
  /** Image to crop (any URL; foreign ones are loaded via the download proxy). */
  src: string;
  initialCrop?: CoverCrop | null;
  /** Gallery name/subtitle for the caption preview. */
  name: string;
  meta?: string;
  onCancel: () => void;
  onConfirm: (blob: Blob, crop: CoverCrop) => Promise<void>;
  /** Use the picked image as it is (no crop). */
  onSkip?: () => Promise<void> | void;
  skipLabel?: string;
  /** Width / height of the frame and the result (default 4:5). */
  aspect?: number;
  heading?: string;
  hint?: string;
  /** Offer the gallery-card caption overlay (only makes sense for 4:5 covers). */
  captionPreview?: boolean;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState('');
  const [crop, setCrop] = useState<CoverCrop>({ ...DEFAULT_CROP, ...(initialCrop ?? {}) });
  const [dragging, setDragging] = useState(false);
  const [showCaption, setShowCaption] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      if (cancelled) return;
      setImg(image);
      setCrop((c) => clampCrop(image, c, aspect));
    };
    image.onerror = () => !cancelled && setLoadError('Das Bild konnte nicht geladen werden.');
    image.src = toFetchable(src);
    return () => {
      cancelled = true;
    };
  }, [src, aspect]);

  // Keep the canvas sized to its frame (sharp on retina screens).
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setFrame({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img || !frame.w) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(frame.w * dpr);
    const h = Math.round(frame.h * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) drawCrop(ctx, img, crop, w, h);
  }, [img, crop, frame]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  const update = useCallback(
    (fn: (c: CoverCrop) => CoverCrop) => setCrop((c) => (img ? clampCrop(img, fn(c), aspect) : fn(c))),
    [img, aspect],
  );

  const pan = (dx: number, dy: number) =>
    update((c) => {
      if (!img || !frame.w) return c;
      const { rw, rh } = rotatedSize(img, c.rotation);
      const s = scaleFor(img, c, frame.w, frame.h);
      return { ...c, cx: c.cx - dx / (s * rw), cy: c.cy - dy / (s * rh) };
    });

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current > 0) {
        const ratio = dist / pinchDist.current;
        update((c) => ({ ...c, zoom: c.zoom * ratio }));
      }
      pinchDist.current = dist;
      return;
    }
    pan(next.x - prev.x, next.y - prev.y);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinchDist.current = 0;
    if (pointers.current.size === 0) setDragging(false);
  };

  // Wheel zoom needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      update((c) => ({ ...c, zoom: c.zoom * Math.exp(-e.deltaY * 0.0015) }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [update]);

  // Rotating/mirroring keeps the same spot of the photo in the middle.
  const rotate = (dir: 1 | -1) =>
    update((c) => {
      const clockwise = dir === 1;
      const turn = (clockwise ? 1 : 3) * (c.flipX ? 3 : 1);
      return {
        ...c,
        rotation: (c.rotation + turn) % 4,
        cx: clockwise ? 1 - c.cy : c.cy,
        cy: clockwise ? c.cx : 1 - c.cx,
      };
    });
  const flip = () => update((c) => ({ ...c, flipX: !c.flipX, cx: 1 - c.cx }));

  const confirm = async () => {
    if (!img) return;
    setBusy(true);
    setError('');
    try {
      const blob = await renderCover(img, crop, aspect);
      await onConfirm(blob, crop);
    } catch (err) {
      setError(
        err instanceof DOMException && err.name === 'SecurityError'
          ? 'Dieses Bild darf aus Sicherheitsgründen nicht bearbeitet werden (fremde Quelle).'
          : err instanceof Error
            ? err.message
            : 'Speichern fehlgeschlagen.',
      );
      setBusy(false);
    }
  };

  const skip = async () => {
    if (!onSkip) return;
    setBusy(true);
    setError('');
    try {
      await onSkip();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Übernehmen fehlgeschlagen.');
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label={heading}
        className="bg-[#111] border border-white/10 rounded-xl w-full max-w-3xl my-auto"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="text-white font-medium">{heading}</h3>
            <p className="text-xs text-stone-500 mt-0.5">{hint}</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="text-stone-400 hover:text-white p-1"
            aria-label="Abbrechen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 grid gap-6 md:grid-cols-[minmax(0,320px)_1fr]">
          {/* Frame */}
          <div className="mx-auto w-full max-w-[320px]">
            <div
              ref={frameRef}
              style={{ aspectRatio: aspect }}
              className={`relative w-full rounded-lg overflow-hidden bg-black select-none touch-none ${
                dragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              data-testid="crop-frame"
            >
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full"
                style={{ filter: isNeutral(crop) ? undefined : filterString(crop) }}
              />
              {!img && !loadError && (
                <div className="absolute inset-0 flex items-center justify-center text-stone-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              )}
              {loadError && (
                <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-red-400">
                  {loadError}
                </div>
              )}
              {img && captionPreview && showCaption && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/90 via-black/40 to-transparent flex flex-col justify-end p-5">
                  <p className="text-white text-lg font-light leading-tight line-clamp-2">{name || 'Galerie'}</p>
                  {meta && <p className="text-stone-300 text-xs mt-1 line-clamp-1">{meta}</p>}
                </div>
              )}
              {img && dragging && (
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }, (_, i) => (
                    <div key={i} className="border border-white/25" />
                  ))}
                </div>
              )}
            </div>
            {captionPreview && (
              <label className="flex items-center gap-2 text-xs text-stone-400 mt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCaption}
                  onChange={(e) => setShowCaption(e.target.checked)}
                  className="accent-stone-400"
                />
                Beschriftung der Kachel einblenden
              </label>
            )}
            <p className="text-xs text-stone-500 mt-1">Ziehen zum Verschieben, Mausrad oder zwei Finger zum Zoomen.</p>
          </div>

          {/* Controls */}
          <div className="space-y-5">
            <div>
              <p className="text-xs text-stone-400 tracking-wide uppercase mb-2">Zoom</p>
              <div className="flex items-center gap-3">
                <ZoomOut className="w-4 h-4 text-stone-500 flex-shrink-0" />
                <input
                  type="range"
                  min={1}
                  max={MAX_ZOOM}
                  step={0.01}
                  value={crop.zoom}
                  aria-label="Zoom"
                  onChange={(e) => update((c) => ({ ...c, zoom: Number(e.target.value) }))}
                  className="w-full accent-stone-300"
                />
                <ZoomIn className="w-4 h-4 text-stone-500 flex-shrink-0" />
              </div>
            </div>

            <div>
              <p className="text-xs text-stone-400 tracking-wide uppercase mb-2">Drehen & Spiegeln</p>
              <div className="flex flex-wrap gap-2">
                <ToolButton onClick={() => rotate(-1)} label="Links drehen" icon={<RotateCcw className="w-4 h-4" />} />
                <ToolButton onClick={() => rotate(1)} label="Rechts drehen" icon={<RotateCw className="w-4 h-4" />} />
                <ToolButton
                  onClick={flip}
                  label="Spiegeln"
                  active={crop.flipX}
                  icon={<FlipHorizontal2 className="w-4 h-4" />}
                />
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-stone-400 tracking-wide uppercase">Anpassen</p>
              <Slider
                label="Helligkeit"
                value={crop.brightness}
                onChange={(v) => update((c) => ({ ...c, brightness: v }))}
              />
              <Slider
                label="Kontrast"
                value={crop.contrast}
                onChange={(v) => update((c) => ({ ...c, contrast: v }))}
              />
              <Slider
                label="Sättigung"
                value={crop.saturation}
                min={0}
                onChange={(v) => update((c) => ({ ...c, saturation: v }))}
              />
            </div>

            <button
              type="button"
              onClick={() => update(() => ({ ...DEFAULT_CROP }))}
              className="text-xs text-stone-400 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" /> Alles zurücksetzen
            </button>
          </div>
        </div>

        {error && <p className="px-5 pb-2 text-sm text-red-400">{error}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-4 border-t border-white/10">
          {onSkip && (
            <button
              type="button"
              onClick={skip}
              disabled={busy}
              className="mr-auto text-xs text-stone-400 hover:text-white transition-colors disabled:opacity-50"
            >
              {skipLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="text-sm px-4 py-2 rounded-md border border-white/10 text-stone-300 hover:text-white transition-colors disabled:opacity-50"
          >
            Abbrechen
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy || !img}
            className="text-sm px-4 py-2 rounded-md bg-stone-100 text-stone-900 font-medium hover:bg-white transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {busy ? 'Speichert …' : 'Zuschnitt übernehmen'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ToolButton({
  onClick,
  label,
  icon,
  active,
}: {
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border transition-colors ${
        active ? 'border-stone-300 text-white bg-white/10' : 'border-white/10 text-stone-300 hover:text-white'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function Slider({
  label,
  value,
  onChange,
  min = 0.5,
  max = 1.5,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  const pct = Math.round((value - 1) * 100);
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-stone-300">{label}</span>
        <button
          type="button"
          onClick={() => onChange(1)}
          className="text-stone-500 hover:text-stone-300 tabular-nums"
          title="Zurücksetzen"
        >
          {pct > 0 ? `+${pct}` : pct} %
        </button>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-stone-300"
      />
    </div>
  );
}
