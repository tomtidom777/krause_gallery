import { useEffect, useState } from 'react';
import { X, Download, Trash2, Heart, Lock } from 'lucide-react';
import { loadFavorites, saveFavorites, type FavoriteEntry } from '@/lib/favorites';
import { activityApi, authApi } from '@/lib/api';
import { downloadFilesAsZip } from '@/lib/downloads';
import { useDownloadNamePrompt } from '@/components/DownloadNamePrompt';

export function FavoritesView({ onClose }: { onClose: () => void }) {
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(loadFavorites());
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    done: number;
    total: number;
    stage: 'fetching' | 'zipping';
  }>({ done: 0, total: 0, stage: 'fetching' });
  const [isAdmin, setIsAdmin] = useState(false);
  const { requestName, prompt: namePrompt } = useDownloadNamePrompt();
  const watermarkedCount = favorites.filter((f) => f.watermarked).length;

  useEffect(() => {
    authApi.session().then((s) => setIsAdmin(s.authenticated)).catch(() => setIsAdmin(false));
  }, []);

  const remove = (photoId: string) => {
    const next = favorites.filter((f) => f.photoId !== photoId);
    saveFavorites(next);
    setFavorites(next);
  };

  const downloadAll = async () => {
    const downloadable = favorites.filter((f) => !f.watermarked);
    if (downloadable.length === 0 || downloading) return;
    const visitorName = isAdmin ? null : await requestName();
    setDownloading(true);
    setDownloadProgress({ done: 0, total: downloadable.length, stage: 'fetching' });
    await downloadFilesAsZip(
      downloadable.map((f) => ({ title: f.title, url: f.originalUrl })),
      'favoriten',
      (done, total, stage) => setDownloadProgress({ done, total, stage }),
    );
    setDownloading(false);
    activityApi
      .logDownload({
        gallery_name: 'Favoriten',
        detail: `ZIP – ${downloadable.length} Datei(en)`,
        visitor_name: visitorName,
      })
      .catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-[#111] border border-white/10 rounded-2xl max-w-3xl w-full max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-[#111] border-b border-white/10 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Heart className="w-5 h-5 text-red-500" />
            <h2 className="text-lg font-light tracking-wide">Meine Favoriten</h2>
            <span className="text-xs text-stone-500">({favorites.length})</span>
          </div>
          <div className="flex items-center gap-3">
            {favorites.some((f) => !f.watermarked) && (
              <button
                onClick={downloadAll}
                disabled={downloading}
                className="text-xs text-stone-300 hover:text-white flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {downloading
                  ? downloadProgress.stage === 'zipping'
                    ? 'ZIP wird erstellt …'
                    : `Lade ${downloadProgress.done}/${downloadProgress.total} …`
                  : 'Alle herunterladen'}
              </button>
            )}
            <button onClick={onClose} className="text-stone-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        {downloading && (
          <div className="h-1 bg-white/10 overflow-hidden">
            <div
              className={`h-full bg-stone-300 transition-all ${downloadProgress.stage === 'zipping' ? 'animate-pulse' : ''}`}
              style={{
                width:
                  downloadProgress.stage === 'zipping'
                    ? '100%'
                    : `${downloadProgress.total > 0 ? (downloadProgress.done / downloadProgress.total) * 100 : 0}%`,
              }}
            />
          </div>
        )}

        <div className="p-6">
          {favorites.length === 0 ? (
            <p className="text-stone-500 text-sm text-center py-12">
              Du hast noch keine Favoriten markiert. Klicke auf das Herz-Symbol in einer Galerie, um Fotos zu speichern.
            </p>
          ) : (
            <>
              {watermarkedCount > 0 && (
                <p className="text-xs text-stone-500 flex items-center gap-1.5 mb-4">
                  <Lock className="w-3.5 h-3.5" /> {watermarkedCount} Favorit(en) sind wasserzeichengeschützt und werden beim
                  Sammel-Download übersprungen.
                </p>
              )}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {favorites.map((f) => (
                  <div key={f.photoId} className="relative group rounded-lg overflow-hidden">
                    <img
                      src={f.previewUrl}
                      alt={f.title}
                      loading="lazy"
                      onContextMenu={f.watermarked ? (e) => e.preventDefault() : undefined}
                      draggable={!f.watermarked}
                      className="w-full h-40 object-cover"
                    />
                    {f.watermarked && (
                      <div className="absolute top-2 left-2 bg-black/60 backdrop-blur-sm px-1.5 py-1 rounded-full">
                        <Lock className="w-3 h-3 text-stone-300" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                      <div className="absolute bottom-2 left-2 right-2">
                        <p className="text-xs text-stone-200 truncate">{f.title || 'Foto'}</p>
                        <p className="text-[10px] text-stone-400 truncate">{f.galleryName}</p>
                      </div>
                      <button
                        onClick={() => remove(f.photoId)}
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 flex items-center justify-center text-stone-300 hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      {namePrompt}
    </div>
  );
}
