import { useRef, useState } from 'react';
import { ImagePlus, Crop, Music, X, Loader2 } from 'lucide-react';
import { AudioArtwork } from '@/components/AudioCover';
import { CoverCropEditor } from '@/components/CoverCropEditor';
import { ownCoverUrl } from '@/lib/media';

/**
 * Admin dialog for an audio entry's cover: upload an image (opens the crop
 * editor in a square frame, like album art), re-crop the current one, or go
 * back to the generated "MP3 display" cover.
 */
export function AudioCoverDialog({
  title,
  previewUrl,
  mediaUrls,
  onSaveImage,
  onUseGenerated,
  onClose,
}: {
  title: string;
  previewUrl: string | null | undefined;
  mediaUrls: (string | null | undefined)[];
  /** Upload the finished (cropped) cover. */
  onSaveImage: (blob: Blob) => Promise<void>;
  onUseGenerated: () => Promise<void>;
  onClose: () => void;
}) {
  const current = ownCoverUrl(previewUrl, ...mediaUrls);
  const [editing, setEditing] = useState<{ src: string; revoke: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const closeEditor = () => {
    if (editing?.revoke) URL.revokeObjectURL(editing.src);
    setEditing(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const useGenerated = async () => {
    setBusy(true);
    setError('');
    try {
      await onUseGenerated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    }
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-[65] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Audio-Cover"
        onClick={(e) => e.stopPropagation()}
        className="bg-[#111] border border-white/10 rounded-xl w-full max-w-md"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="min-w-0">
            <h3 className="text-white font-medium">Cover</h3>
            <p className="text-xs text-stone-500 truncate">{title || 'Audio'}</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-white p-1" aria-label="Schließen">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <AudioArtwork
            title={title}
            previewUrl={previewUrl}
            mediaUrls={mediaUrls}
            className="w-48 aspect-square rounded-lg mx-auto block"
          />
          <p className="text-xs text-stone-500 text-center">
            {current ? 'Eigenes Bild als Cover.' : 'Automatische MP3-Anzeige als Cover.'}
          </p>
          <div className="grid gap-2">
            <button
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="flex items-center justify-center gap-2 bg-stone-100 text-stone-900 rounded-lg py-2.5 text-sm font-medium hover:bg-white transition-colors disabled:opacity-50"
            >
              <ImagePlus className="w-4 h-4" /> Bild hochladen & zuschneiden
            </button>
            {current && (
              <button
                onClick={() => setEditing({ src: current, revoke: false })}
                disabled={busy}
                className="flex items-center justify-center gap-2 border border-white/15 text-stone-200 rounded-lg py-2.5 text-sm hover:border-white/30 transition-colors disabled:opacity-50"
              >
                <Crop className="w-4 h-4" /> Aktuelles Cover zuschneiden
              </button>
            )}
            {current && (
              <button
                onClick={useGenerated}
                disabled={busy}
                className="flex items-center justify-center gap-2 border border-white/15 text-stone-200 rounded-lg py-2.5 text-sm hover:border-white/30 transition-colors disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Music className="w-4 h-4" />} MP3-Anzeige verwenden
              </button>
            )}
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            aria-label="Cover-Bild"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setEditing({ src: URL.createObjectURL(file), revoke: true });
            }}
          />
        </div>
      </div>

      {editing && (
        <CoverCropEditor
          src={editing.src}
          name={title}
          aspect={1}
          heading="Cover zuschneiden & bearbeiten"
          hint="Quadratisch, wie ein Album-Cover."
          captionPreview={false}
          onCancel={closeEditor}
          onConfirm={async (blob) => {
            await onSaveImage(blob);
            closeEditor();
            onClose();
          }}
        />
      )}
    </div>
  );
}
