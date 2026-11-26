import { ProtectedImage } from '@/components/ProtectedImage';
import { useState } from 'react';
import { X, Download, Trash2, Heart, Lock, Send, Check } from 'lucide-react';
import { loadFavorites, saveFavorites, type FavoriteEntry } from '@/lib/favorites';
import { activityApi } from '@/lib/api';
import { downloadFilesAsZip } from '@/lib/downloads';

export function FavoritesView({ onClose }: { onClose: () => void }) {
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(loadFavorites());
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    done: number;
    total: number;
    stage: 'fetching' | 'zipping';
  }>({ done: 0, total: 0, stage: 'fetching' });
  const watermarkedCount = favorites.filter((f) => f.watermarked).length;
  const [showSend, setShowSend] = useState(false);
  const [senderName, setSenderName] = useState('');
  const [senderMessage, setSenderMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Sends the favorites (grouped per gallery) to the photographer's activity
  // feed -- e.g. a client picking shots for editing or prints.
  const sendSelection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setSendResult(null);
    const byGallery = new Map<string, string[]>();
    favorites.forEach((f) => byGallery.set(f.galleryId, [...(byGallery.get(f.galleryId) ?? []), f.photoId]));
    try {
      const result = await activityApi.sendFavorites({
        name: senderName,
        message: senderMessage,
        items: Array.from(byGallery, ([gallery_id, photo_ids]) => ({ gallery_id, photo_ids })),
      });
      setSendResult({ ok: true, text: `Danke! ${result.photos} Foto(s) wurden übermittelt.` });
      setShowSend(false);
    } catch (err) {
      setSendResult({ ok: false, text: err instanceof Error ? err.message : 'Senden fehlgeschlagen.' });
    }
    setSending(false);
  };

  const remove = (photoId: string) => {
    const next = favorites.filter((f) => f.photoId !== photoId);
    saveFavorites(next);
    setFavorites(next);
  };

  const downloadAll = async () => {
    const downloadable = favorites.filter((f) => !f.watermarked);
    if (downloadable.length === 0 || downloading) return;
    setDownloading(true);
    setDownloadProgress({ done: 0, total: downloadable.length, stage: 'fetching' });
    await downloadFilesAsZip(
      downloadable.map((f) => ({ title: f.title, url: f.originalUrl })),
      'favoriten',
      (done, total, stage) => setDownloadProgress({ done, total, stage }),
    );
    setDownloading(false);
    activityApi
      .logDownload({ gallery_name: 'Favoriten', detail: `ZIP – ${downloadable.length} Datei(en)` })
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
          {favorites.length > 0 && (
            <div className="mb-6 bg-white/[0.02] border border-white/10 rounded-lg p-4">
              {showSend ? (
                <form onSubmit={sendSelection} className="space-y-3">
                  <p className="text-sm text-stone-200">Auswahl an den Fotografen senden</p>
                  <input
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="Dein Name (optional)"
                    maxLength={100}
                    className="modal-input text-sm"
                  />
                  <textarea
                    value={senderMessage}
                    onChange={(e) => setSenderMessage(e.target.value)}
                    placeholder="Nachricht, z. B. „Bitte diese als Abzug“ (optional)"
                    maxLength={1000}
                    rows={2}
                    className="modal-input text-sm resize-none"
                  />
                  <p className="text-[11px] text-stone-500 leading-relaxed">
                    Übermittelt werden nur die Dateinamen deiner {favorites.length} Favoriten sowie Name und
                    Nachricht, falls angegeben — freiwillig und nur zur Bearbeitung deiner Auswahl.
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      disabled={sending}
                      className="flex items-center gap-1.5 bg-stone-100 text-stone-900 text-xs font-medium px-3 py-2 rounded-md hover:bg-white transition-colors disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" /> {sending ? 'Sendet …' : 'Senden'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSend(false)}
                      className="text-xs text-stone-400 hover:text-stone-200"
                    >
                      Abbrechen
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-xs text-stone-400">
                    Fertig ausgesucht? Schick deine Favoriten direkt an den Fotografen.
                  </p>
                  <button
                    onClick={() => {
                      setShowSend(true);
                      setSendResult(null);
                    }}
                    className="flex items-center gap-1.5 text-xs border border-white/15 text-stone-200 px-3 py-2 rounded-md hover:bg-white/5 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" /> Auswahl senden
                  </button>
                </div>
              )}
              {sendResult && (
                <p className={`text-xs mt-3 flex items-center gap-1.5 ${sendResult.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                  {sendResult.ok && <Check className="w-3.5 h-3.5" />} {sendResult.text}
                </p>
              )}
            </div>
          )}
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
                    <ProtectedImage
                      protect={!!f.watermarked}
                      src={f.previewUrl}
                      alt={f.title}
                      loading="lazy"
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
    </div>
  );
}
