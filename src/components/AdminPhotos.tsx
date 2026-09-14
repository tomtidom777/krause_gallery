import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Gallery, GalleryPhoto } from '@/lib/supabase';
import { X, Plus, Trash2, ArrowUp, ArrowDown, HardDrive, RefreshCw, Video, Image } from 'lucide-react';
import { DriveFolderPicker } from '@/components/DriveFolderPicker';

export function AdminPhotos({ gallery, onClose }: { gallery: Gallery; onClose: () => void }) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [originalUrl, setOriginalUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video'>('photo');
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState('');

  const fetchPhotos = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('gallery_photos')
      .select('*')
      .eq('gallery_id', gallery.id)
      .order('sort_order', { ascending: true });
    setPhotos((data as GalleryPhoto[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    fetchPhotos();
  }, [gallery.id]);

  const addPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewUrl || !originalUrl) return;
    setAdding(true);
    const maxOrder = photos.length > 0 ? Math.max(...photos.map((p) => p.sort_order)) : 0;
    await supabase.from('gallery_photos').insert({
      gallery_id: gallery.id,
      title: title || '',
      preview_url: previewUrl,
      original_url: originalUrl,
      video_url: mediaType === 'video' ? videoUrl || originalUrl : null,
      media_type: mediaType,
      sort_order: maxOrder + 1,
    });
    setTitle('');
    setPreviewUrl('');
    setOriginalUrl('');
    setVideoUrl('');
    setMediaType('photo');
    setAdding(false);
    fetchPhotos();
  };

  const deletePhoto = async (photo: GalleryPhoto) => {
    if (!confirm('Eintrag entfernen?')) return;
    await supabase.from('gallery_photos').delete().eq('id', photo.id);
    fetchPhotos();
  };

  const movePhoto = async (photo: GalleryPhoto, direction: 'up' | 'down') => {
    const idx = photos.findIndex((p) => p.id === photo.id);
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === photos.length - 1) return;
    const swap = direction === 'up' ? photos[idx - 1] : photos[idx + 1];
    await supabase.from('gallery_photos').update({ sort_order: swap.sort_order }).eq('id', photo.id);
    await supabase.from('gallery_photos').update({ sort_order: photo.sort_order }).eq('id', swap.id);
    fetchPhotos();
  };

  const syncFromDrive = async () => {
    if (!gallery.drive_folder_id) {
      setSyncResult('Diese Galerie hat keinen Drive-Ordner zugewiesen.');
      return;
    }
    setSyncing(true);
    setSyncResult('');
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-api/sync?folder_id=${gallery.drive_folder_id}&gallery_id=${gallery.id}`,
        { headers: { Authorization: `Bearer ${session?.access_token}` } },
      );
      const data = await res.json();
      if (res.ok) {
        setSyncResult(`${data.inserted} neue Medien, ${data.skipped} bereits vorhanden.`);
        fetchPhotos();
      } else {
        setSyncResult(`Fehler: ${data.error ?? 'Unbekannt'}`);
      }
    } catch {
      setSyncResult('Sync fehlgeschlagen.');
    }
    setSyncing(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-[#111] border border-white/10 rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-[#111] border-b border-white/10 px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-light tracking-wide">Fotos & Videos verwalten</h2>
            <p className="text-xs text-stone-400">{gallery.name}</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Drive sync */}
          {gallery.drive_folder_id && (
            <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-stone-200">
                  <HardDrive className="w-4 h-4 text-stone-400" />
                  <span>Google Drive Sync</span>
                </div>
                <button
                  onClick={syncFromDrive}
                  disabled={syncing}
                  className="text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors disabled:opacity-50"
                >
                  {syncing ? 'Lädt …' : 'Medien aus Drive laden'}
                </button>
              </div>
              {syncResult && <p className="text-xs text-stone-400">{syncResult}</p>}
            </div>
          )}

          {/* Drive folder picker */}
          <DriveFolderPicker
            onPick={(previewProxy, fileName, isVideo) => {
              setPreviewUrl(previewProxy);
              setOriginalUrl(previewProxy.replace('size=thumbnail', 'size=full'));
              if (isVideo) {
                setMediaType('video');
                setVideoUrl(previewProxy.replace('size=thumbnail', 'size=full'));
                if (!title) setTitle(fileName.replace(/\.[^/.]+$/, ''));
              } else {
                setMediaType('photo');
                setVideoUrl('');
              }
            }}
            label="Foto oder Video aus Drive"
          />

          {/* Add form */}
          <form onSubmit={addPhoto} className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm text-stone-200">
              <Plus className="w-4 h-4" /> Hinzufügen
            </div>
            {/* Media type toggle */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMediaType('photo')}
                className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border transition-colors ${
                  mediaType === 'photo' ? 'border-stone-300 text-white bg-white/10' : 'border-white/10 text-stone-400 hover:text-stone-200'
                }`}
              >
                <Image className="w-3.5 h-3.5" /> Foto
              </button>
              <button
                type="button"
                onClick={() => setMediaType('video')}
                className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border transition-colors ${
                  mediaType === 'video' ? 'border-stone-300 text-white bg-white/10' : 'border-white/10 text-stone-400 hover:text-stone-200'
                }`}
              >
                <Video className="w-3.5 h-3.5" /> Video
              </button>
            </div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Titel (optional)"
              className="modal-input"
            />
            <input
              value={previewUrl}
              onChange={(e) => setPreviewUrl(e.target.value)}
              placeholder={mediaType === 'video' ? 'Vorschaubild / Poster URL' : 'Vorschau-Bild URL'}
              required
              className="modal-input"
            />
            <input
              value={originalUrl}
              onChange={(e) => setOriginalUrl(e.target.value)}
              placeholder={mediaType === 'video' ? 'Original-Bild URL (für Download)' : 'Original-Bild URL (für Download)'}
              required
              className="modal-input"
            />
            {mediaType === 'video' && (
              <input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="Video URL (für Abspielen) — leer = wie Original"
                className="modal-input"
              />
            )}
            <button
              type="submit"
              disabled={adding}
              className="bg-stone-100 text-stone-900 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white transition-colors disabled:opacity-50"
            >
              {adding ? 'Fügt hinzu …' : 'Hinzufügen'}
            </button>
          </form>

          {/* Photo list */}
          {loading ? (
            <p className="text-stone-500 text-sm">Lade …</p>
          ) : photos.length === 0 ? (
            <p className="text-stone-500 text-sm">Keine Medien in dieser Galerie.</p>
          ) : (
            <div className="space-y-2">
              {photos.map((photo, idx) => (
                <div key={photo.id} className="flex items-center gap-3 bg-white/[0.02] border border-white/5 rounded-lg p-3">
                  <img src={photo.preview_url} alt="" className="w-14 h-14 rounded object-cover flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      {photo.media_type === 'video' && <Video className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />}
                      <p className="text-sm text-stone-200 truncate">{photo.title || 'Ohne Titel'}</p>
                    </div>
                    <p className="text-xs text-stone-500 truncate">{photo.preview_url}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => movePhoto(photo, 'up')}
                      disabled={idx === 0}
                      className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => movePhoto(photo, 'down')}
                      disabled={idx === photos.length - 1}
                      className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => deletePhoto(photo)}
                      className="w-8 h-8 rounded flex items-center justify-center text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
