import { useEffect, useState } from 'react';
import { siteSettingsApi, uploadsApi } from '@/lib/api';
import type { SiteSettings } from '@/lib/api';
import { Image as ImageIcon, Type, Ban, Upload } from 'lucide-react';

type Mode = SiteSettings['watermark_mode'];

export function AdminWatermark() {
  const [mode, setMode] = useState<Mode>('none');
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    siteSettingsApi
      .get()
      .then((s) => {
        if (!s) return;
        setMode(s.watermark_mode);
        setText(s.watermark_text);
        setImageUrl(s.watermark_image_url);
      })
      .catch(() => { /* ignore */ })
      .finally(() => setLoading(false));
  }, []);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const { url } = await uploadsApi.upload(file);
      setImageUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
    setUploading(false);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await siteSettingsApi.save({
        watermark_mode: mode,
        watermark_text: text,
        watermark_image_url: imageUrl,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    }
    setSaving(false);
  };

  if (loading) {
    return <div className="max-w-2xl h-40 bg-white/5 animate-pulse rounded-lg" />;
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-light tracking-tight mb-2">Wasserzeichen</h1>
      <p className="text-sm text-stone-400 mb-6 leading-relaxed">
        Ein Wasserzeichen wird direkt in die Bilddatei eingerechnet (nicht nur eine Overlay-Optik) und
        gilt für alle Galerien, bei denen es in den Galerie-Einstellungen aktiviert ist. Videos werden
        nicht mit einem Wasserzeichen versehen.
      </p>

      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-5">
        <div className="flex gap-2">
          <ModeButton active={mode === 'none'} onClick={() => setMode('none')} icon={<Ban className="w-3.5 h-3.5" />} label="Aus" />
          <ModeButton active={mode === 'image'} onClick={() => setMode('image')} icon={<ImageIcon className="w-3.5 h-3.5" />} label="Bild" />
          <ModeButton active={mode === 'text'} onClick={() => setMode('text')} icon={<Type className="w-3.5 h-3.5" />} label="Text" />
        </div>

        {mode === 'image' && (
          <div className="space-y-3">
            <label className="text-xs text-stone-400 tracking-wide uppercase block">Wasserzeichen-Bild</label>
            {imageUrl && (
              <div className="h-28 bg-black/30 rounded-lg overflow-hidden flex items-center justify-center">
                <img src={imageUrl} alt="" className="max-h-full max-w-full object-contain" />
              </div>
            )}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={uploading}
              onChange={(e) => handleUpload(e.target.files?.[0])}
              className="block w-full text-sm text-stone-400 file:mr-3 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-stone-100 file:text-stone-900 hover:file:bg-white file:cursor-pointer cursor-pointer"
            />
            {uploading && (
              <p className="text-xs text-stone-400 flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" /> Lädt hoch …
              </p>
            )}
            <p className="text-xs text-stone-500">
              Am besten ein PNG mit transparentem Hintergrund (z. B. ein Logo oder eine Signatur). Wird
              unten rechts, halbtransparent und verkleinert, auf jedes Foto gesetzt.
            </p>
          </div>
        )}

        {mode === 'text' && (
          <div className="space-y-2">
            <label className="text-xs text-stone-400 tracking-wide uppercase block">Wasserzeichen-Text</label>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="z. B. © krause.productions"
              className="modal-input"
            />
            <p className="text-xs text-stone-500">
              Wird unten rechts, halbtransparent, auf jedes Foto gesetzt.
            </p>
          </div>
        )}

        {error && <p className="text-sm text-red-400">{error}</p>}

        <button
          onClick={save}
          disabled={saving}
          className="bg-stone-100 text-stone-900 px-5 py-2.5 rounded-lg text-sm font-medium tracking-wide hover:bg-white transition-colors disabled:opacity-50"
        >
          {saving ? 'Speichert …' : saved ? 'Gespeichert ✓' : 'Speichern'}
        </button>
      </div>
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border transition-colors ${
        active ? 'border-stone-300 text-white bg-white/10' : 'border-white/10 text-stone-400 hover:text-stone-200'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
