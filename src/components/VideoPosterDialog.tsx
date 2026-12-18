import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RotateCcw, X, Loader2, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { CoverCropEditor } from '@/components/CoverCropEditor';
import { toFetchable } from '@/lib/downloads';

const FRAME = 1 / 25;
const MAX_WIDTH = 1920;

const fmt = (t: number) => {
  if (!Number.isFinite(t)) return '0:00.0';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

/**
 * Admin dialog for a video's title image ("Titelbild"/poster): scrub to any
 * moment of the video and take that frame, or upload an image -- both then
 * open the crop editor in the video's own aspect ratio. Can also drop an own
 * poster again (the site then shows an early frame of the video itself).
 * Frames are grabbed client-side (<video> + <canvas>), since the server has
 * no ffmpeg.
 */
export function VideoPosterDialog({
  title,
  videoUrl,
  posterUrl,
  onSave,
  onRemove,
  onClose,
}: {
  title: string;
  videoUrl: string;
  /** The video's own poster, or null when it has none. */
  posterUrl: string | null;
  onSave: (blob: Blob) => Promise<void>;
  onRemove: () => Promise<void>;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const probing = useRef(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [aspect, setAspect] = useState(16 / 9);
  const [videoError, setVideoError] = useState(false);
  const [editing, setEditing] = useState<{ src: string; revoke: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => {
    if (editing?.revoke) URL.revokeObjectURL(editing.src);
  }, [editing]);

  const seek = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, Math.min(duration || 0, t));
  };

  const takeFrame = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    v.pause();
    const scale = Math.min(1, MAX_WIDTH / v.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    setError('');
    try {
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (blob) setEditing({ src: URL.createObjectURL(blob), revoke: true });
          else setError('Das Bild konnte nicht aus dem Video gelesen werden – bitte ein Bild hochladen.');
        },
        'image/jpeg',
        0.92,
      );
    } catch {
      setError('Das Bild konnte nicht aus dem Video gelesen werden – bitte ein Bild hochladen.');
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await onRemove();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    }
    setBusy(false);
  };

  const stepBtn = 'w-9 h-9 rounded-lg border border-white/15 text-stone-200 flex items-center justify-center hover:border-white/30 disabled:opacity-40';

  return (
    <div className="fixed inset-0 z-[65] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Video-Titelbild"
        onClick={(e) => e.stopPropagation()}
        className="bg-[#111] border border-white/10 rounded-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="min-w-0">
            <h3 className="text-white font-medium">Titelbild für Video</h3>
            <p className="text-xs text-stone-500 truncate">{title || 'Video'}</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-white p-1" aria-label="Schließen">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-stone-500 mb-2">Stelle aus dem Video wählen</p>
            <div className="bg-black rounded-lg overflow-hidden">
              <video
                ref={videoRef}
                src={toFetchable(videoUrl)}
                controls
                muted
                playsInline
                preload="auto"
                className="w-full max-h-[45vh] bg-black"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight);
                  if (Number.isFinite(v.duration)) {
                    setDuration(v.duration);
                    // Skip the often black very first frame.
                    v.currentTime = Math.min(1, v.duration * 0.1);
                  } else {
                    // Recordings (e.g. browser/screen-recorded WebM) often carry
                    // no duration; seeking far past the end makes the browser
                    // work it out, reported via durationchange below.
                    probing.current = true;
                    v.currentTime = 1e101;
                  }
                }}
                onDurationChange={(e) => {
                  const v = e.currentTarget;
                  if (!probing.current || !Number.isFinite(v.duration)) return;
                  probing.current = false;
                  setDuration(v.duration);
                  v.currentTime = Math.min(1, v.duration * 0.1);
                }}
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onSeeked={(e) => setTime(e.currentTarget.currentTime)}
                onError={() => setVideoError(true)}
              />
            </div>
            {videoError ? (
              <p className="text-xs text-amber-400 mt-2">
                Dieses Video kann der Browser nicht abspielen – du kannst aber ein Bild hochladen.
              </p>
            ) : (
              <>
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={FRAME}
                  value={time}
                  onChange={(e) => seek(Number(e.target.value))}
                  aria-label="Stelle im Video"
                  className="w-full mt-3 accent-stone-200"
                />
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <button onClick={() => seek(time - 1)} className={stepBtn} title="1 Sekunde zurück" aria-label="1 Sekunde zurück">
                    <ChevronsLeft className="w-4 h-4" />
                  </button>
                  <button onClick={() => seek(time - FRAME)} className={stepBtn} title="1 Bild zurück" aria-label="1 Bild zurück">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs text-stone-400 tabular-nums w-24 text-center">
                    {fmt(time)} / {fmt(duration)}
                  </span>
                  <button onClick={() => seek(time + FRAME)} className={stepBtn} title="1 Bild vor" aria-label="1 Bild vor">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button onClick={() => seek(time + 1)} className={stepBtn} title="1 Sekunde vor" aria-label="1 Sekunde vor">
                    <ChevronsRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={takeFrame}
                    disabled={busy || !duration}
                    className="ml-auto flex items-center gap-2 bg-stone-100 text-stone-900 rounded-lg px-4 py-2 text-sm font-medium hover:bg-white transition-colors disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" /> Dieses Bild verwenden
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="border-t border-white/10 pt-4 flex flex-col sm:flex-row gap-4 sm:items-center">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="w-24 flex-shrink-0 rounded overflow-hidden bg-white/5" style={{ aspectRatio: aspect }}>
                {posterUrl ? (
                  <img src={posterUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px] text-stone-500 text-center px-1">
                    Videoanfang
                  </div>
                )}
              </div>
              <p className="text-xs text-stone-500">
                {posterUrl ? 'Aktuelles Titelbild.' : 'Noch kein eigenes Titelbild – es wird ein Bild vom Videoanfang gezeigt.'}
              </p>
            </div>
            <div className="grid gap-2 sm:w-56">
              <button
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                className="flex items-center justify-center gap-2 border border-white/15 text-stone-200 rounded-lg py-2 text-sm hover:border-white/30 transition-colors disabled:opacity-50"
              >
                <ImagePlus className="w-4 h-4" /> Bild hochladen
              </button>
              {posterUrl && (
                <button
                  onClick={remove}
                  disabled={busy}
                  className="flex items-center justify-center gap-2 border border-white/15 text-stone-400 rounded-lg py-2 text-sm hover:border-white/30 hover:text-stone-200 transition-colors disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />} Titelbild entfernen
                </button>
              )}
            </div>
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            aria-label="Titelbild-Datei"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setEditing({ src: URL.createObjectURL(file), revoke: true });
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {editing && (
        <CoverCropEditor
          src={editing.src}
          name={title}
          aspect={aspect}
          heading="Titelbild zuschneiden & bearbeiten"
          hint="Im Format des Videos – so erscheint es vor dem Abspielen."
          captionPreview={false}
          onCancel={() => setEditing(null)}
          onConfirm={async (blob) => {
            await onSave(blob);
            setEditing(null);
            onClose();
          }}
        />
      )}
    </div>
  );
}
