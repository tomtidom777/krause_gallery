import { useEffect, useState } from 'react';
import { adminGalleriesApi, driveApi, siteSettingsApi } from '@/lib/api';
import type { Gallery, GalleryPhoto, GalleryDriveFolder } from '@/lib/api';
import { X, Plus, Trash2, ArrowUp, ArrowDown, HardDrive, Upload, Video, Image, Stamp, FolderOpen, RefreshCw } from 'lucide-react';
import { isWatermarkConfigured } from '@/lib/watermark';
import { openMediaPicker } from '@/lib/googleDrivePicker';
import { DriveFolderPicker } from '@/components/DriveFolderPicker';

export function AdminPhotos({ gallery, onClose }: { gallery: Gallery; onClose: () => void }) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [title, setTitle] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video'>('photo');
  const [adding, setAdding] = useState(false);
  const [driveFolders, setDriveFolders] = useState<GalleryDriveFolder[]>([]);
  const [loadingDriveFolders, setLoadingDriveFolders] = useState(true);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  // A folder-link id currently being synced/removed, 'new' while linking a
  // freshly-picked folder, or 'all' during "alle jetzt synchronisieren".
  const [syncingFolderId, setSyncingFolderId] = useState<string | null>(null);
  const [folderActionResult, setFolderActionResult] = useState('');
  const [pickingMedia, setPickingMedia] = useState(false);
  const [pickerError, setPickerError] = useState('');
  // The classic dropdown-based picker is the default (only needs the OAuth
  // connection, no separate API key) — the native Google Picker is opt-in.
  const [useClassicPicker, setUseClassicPicker] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [watermarkConfigured, setWatermarkConfigured] = useState(true);

  useEffect(() => {
    siteSettingsApi.get().then((s) => setWatermarkConfigured(isWatermarkConfigured(s))).catch(() => setWatermarkConfigured(true));
  }, []);

  // Used after every mutation (add/delete/reorder/watermark toggle) --
  // deliberately does NOT touch `loading`, which would otherwise briefly
  // collapse the whole (possibly long) photo list down to a one-line "Lade
  // …" placeholder and back on every single click, causing the scrollable
  // dialog to jump back to the top each time.
  const refreshPhotos = async () => {
    try {
      setPhotos(await adminGalleriesApi.photos(gallery.id));
    } catch {
      setPhotos([]);
    }
  };

  useEffect(() => {
    setLoading(true);
    setSelected(new Set());
    refreshPhotos().finally(() => setLoading(false));
  }, [gallery.id]);

  const refreshDriveFolders = async () => {
    try {
      setDriveFolders(await adminGalleriesApi.driveFolders(gallery.id));
    } catch {
      setDriveFolders([]);
    }
  };

  useEffect(() => {
    setLoadingDriveFolders(true);
    refreshDriveFolders().finally(() => setLoadingDriveFolders(false));
  }, [gallery.id]);

  const addPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaUrl) return;
    setAdding(true);
    // One URL is enough — for a photo it's both the preview and the full
    // original; for a video, the optional poster falls back to the video
    // itself if left blank (matches how Drive/local uploads already work).
    await adminGalleriesApi.addPhoto(gallery.id, {
      title: title || '',
      preview_url: mediaType === 'video' ? posterUrl || mediaUrl : mediaUrl,
      original_url: mediaUrl,
      video_url: mediaType === 'video' ? mediaUrl : null,
      media_type: mediaType,
    });
    setTitle('');
    setMediaUrl('');
    setPosterUrl('');
    setMediaType('photo');
    setAdding(false);
    refreshPhotos();
  };

  const deletePhoto = async (photo: GalleryPhoto) => {
    if (!confirm('Eintrag entfernen?')) return;
    await adminGalleriesApi.removePhoto(gallery.id, photo.id);
    setSelected((prev) => {
      if (!prev.has(photo.id)) return prev;
      const next = new Set(prev);
      next.delete(photo.id);
      return next;
    });
    refreshPhotos();
  };

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelected((prev) => (prev.size === photos.length ? new Set() : new Set(photos.map((p) => p.id))));
  };

  const deleteSelected = async () => {
    if (selected.size === 0 || deletingSelected) return;
    if (!confirm(`${selected.size} Eintrag/Einträge wirklich entfernen?`)) return;
    setDeletingSelected(true);
    try {
      await adminGalleriesApi.removePhotos(gallery.id, Array.from(selected));
      setSelected(new Set());
      refreshPhotos();
    } finally {
      setDeletingSelected(false);
    }
  };

  const toggleWatermark = async (photo: GalleryPhoto) => {
    await adminGalleriesApi.updatePhoto(gallery.id, photo.id, { watermark_enabled: !photo.watermark_enabled });
    refreshPhotos();
  };

  const setAllWatermark = async (enabled: boolean) => {
    await adminGalleriesApi.setPhotosWatermark(gallery.id, enabled);
    refreshPhotos();
  };

  const movePhoto = async (photo: GalleryPhoto, direction: 'up' | 'down') => {
    const idx = photos.findIndex((p) => p.id === photo.id);
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === photos.length - 1) return;
    const swap = direction === 'up' ? photos[idx - 1] : photos[idx + 1];
    await adminGalleriesApi.updatePhoto(gallery.id, photo.id, { sort_order: swap.sort_order });
    await adminGalleriesApi.updatePhoto(gallery.id, swap.id, { sort_order: photo.sort_order });
    refreshPhotos();
  };

  const addDriveFolder = async (folderId: string, folderName: string) => {
    setSyncingFolderId('new');
    setFolderActionResult('');
    try {
      const result = await adminGalleriesApi.addDriveFolder(gallery.id, folderId, folderName);
      setFolderActionResult(
        result.error
          ? `Ordner verknüpft, aber erster Sync fehlgeschlagen: ${result.error}`
          : `Ordner verknüpft — ${result.inserted} neue Medien.`,
      );
      setShowFolderPicker(false);
      await refreshDriveFolders();
      await refreshPhotos();
    } catch (err) {
      setFolderActionResult(err instanceof Error ? err.message : 'Verknüpfen fehlgeschlagen.');
    }
    setSyncingFolderId(null);
  };

  const syncOneFolder = async (folderRefId: string) => {
    setSyncingFolderId(folderRefId);
    setFolderActionResult('');
    try {
      const result = await adminGalleriesApi.syncDriveFolder(gallery.id, folderRefId);
      setFolderActionResult(`${result.inserted} neu, ${result.removed} entfernt.`);
      await refreshDriveFolders();
      await refreshPhotos();
    } catch (err) {
      setFolderActionResult(err instanceof Error ? err.message : 'Sync fehlgeschlagen.');
    }
    setSyncingFolderId(null);
  };

  const syncAllFolders = async () => {
    setSyncingFolderId('all');
    setFolderActionResult('');
    let totalInserted = 0;
    let totalRemoved = 0;
    for (const folder of driveFolders) {
      try {
        const result = await adminGalleriesApi.syncDriveFolder(gallery.id, folder.id);
        totalInserted += result.inserted;
        totalRemoved += result.removed;
      } catch {
        /* keep syncing the remaining folders even if one fails */
      }
    }
    setFolderActionResult(`${totalInserted} neu, ${totalRemoved} entfernt.`);
    await refreshDriveFolders();
    await refreshPhotos();
    setSyncingFolderId(null);
  };

  const removeDriveFolder = async (folder: GalleryDriveFolder) => {
    if (
      !confirm(
        `Ordner "${folder.folder_name || folder.folder_id}" abmelden? Die daraus importierten Fotos werden mit entfernt.`,
      )
    )
      return;
    setSyncingFolderId(folder.id);
    try {
      await adminGalleriesApi.removeDriveFolder(gallery.id, folder.id);
      await refreshDriveFolders();
      await refreshPhotos();
    } finally {
      setSyncingFolderId(null);
    }
  };

  const pickFromDrive = async () => {
    setPickingMedia(true);
    setPickerError('');
    try {
      const picked = await openMediaPicker({ multiple: true });
      for (const file of picked) {
        const isVideo = file.mimeType?.includes('video/') ?? false;
        const originalUrl = driveApi.imageUrl(file.id, 'full');
        await adminGalleriesApi.addPhoto(gallery.id, {
          title: file.name.replace(/\.[^/.]+$/, ''),
          preview_url: driveApi.imageUrl(file.id, 'thumbnail'),
          original_url: originalUrl,
          video_url: isVideo ? originalUrl : null,
          media_type: isVideo ? 'video' : 'photo',
        });
      }
      if (picked.length > 0) refreshPhotos();
    } catch (err) {
      // Picker unavailable (e.g. GOOGLE_API_KEY missing/invalid) — fall
      // back to the classic dropdown-based picker instead of erroring out.
      setPickerError(err instanceof Error ? err.message : 'Auswahl fehlgeschlagen.');
      setUseClassicPicker(true);
    }
    setPickingMedia(false);
  };

  const addFromClassicPicker = async (previewProxy: string, fileName: string, isVideo: boolean) => {
    const originalUrl = previewProxy.replace('size=thumbnail', 'size=full');
    await adminGalleriesApi.addPhoto(gallery.id, {
      title: fileName.replace(/\.[^/.]+$/, ''),
      preview_url: previewProxy,
      original_url: originalUrl,
      video_url: isVideo ? originalUrl : null,
      media_type: isVideo ? 'video' : 'photo',
    });
    refreshPhotos();
  };

  const uploadLocalFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    setUploadError('');
    try {
      await adminGalleriesApi.uploadMedia(gallery.id, Array.from(files));
      refreshPhotos();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
    setUploadingMedia(false);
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
          {/* Linked Drive folders — a real "dynamic source": each linked
              folder is auto-resynced in the background every ~15 minutes
              (server/lib/driveAutoSync.js) in addition to the manual sync
              buttons here, and mirrors the folder's current contents (a
              file removed from Drive disappears from the gallery too). */}
          <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-sm text-stone-200">
                <HardDrive className="w-4 h-4 text-stone-400" />
                <span>Verknüpfte Drive-Ordner</span>
              </div>
              {driveFolders.length > 0 && (
                <button
                  onClick={syncAllFolders}
                  disabled={syncingFolderId !== null}
                  className="text-xs bg-white/5 border border-white/10 text-stone-200 px-3 py-2 rounded-md hover:bg-white/10 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingFolderId === 'all' ? 'animate-spin' : ''}`} />
                  Alle jetzt synchronisieren
                </button>
              )}
            </div>

            {loadingDriveFolders ? (
              <p className="text-xs text-stone-500">Lade …</p>
            ) : driveFolders.length === 0 ? (
              <p className="text-xs text-stone-500">
                Noch kein Drive-Ordner verknüpft. Neue Dateien darin werden automatisch alle ~15 Minuten
                übernommen, sobald einer verknüpft ist — gelöschte Dateien verschwinden dann ebenso automatisch
                wieder aus der Galerie.
              </p>
            ) : (
              <div className="space-y-1.5">
                {driveFolders.map((folder) => (
                  <div
                    key={folder.id}
                    className="flex items-center justify-between gap-3 bg-white/[0.02] border border-white/5 rounded-md px-3 py-2"
                  >
                    <div className="min-w-0 flex items-center gap-2 text-sm text-stone-200">
                      <FolderOpen className="w-4 h-4 text-stone-400 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="truncate">{folder.folder_name || folder.folder_id}</p>
                        <p className="text-[11px] text-stone-500">
                          {folder.last_synced_at
                            ? `Zuletzt synchronisiert: ${new Date(folder.last_synced_at).toLocaleString('de-DE')}`
                            : 'Noch nicht synchronisiert'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => syncOneFolder(folder.id)}
                        disabled={syncingFolderId !== null}
                        title="Jetzt synchronisieren"
                        className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
                      >
                        <RefreshCw className={`w-4 h-4 ${syncingFolderId === folder.id ? 'animate-spin' : ''}`} />
                      </button>
                      <button
                        onClick={() => removeDriveFolder(folder)}
                        disabled={syncingFolderId !== null}
                        title="Ordner abmelden (entfernt auch seine Fotos)"
                        className="w-8 h-8 rounded flex items-center justify-center text-red-400 hover:bg-red-500/10 disabled:opacity-30 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {folderActionResult && <p className="text-xs text-stone-400">{folderActionResult}</p>}

            {showFolderPicker ? (
              <DriveFolderPicker mode="folder" onPickFolder={addDriveFolder} label="Ordner zum Verknüpfen wählen" />
            ) : (
              <button
                type="button"
                onClick={() => setShowFolderPicker(true)}
                className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Ordner hinzufügen
              </button>
            )}
          </div>

          {/* Two parallel media sources: Drive picker and local server upload —
              both add straight into the same photo list below. */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm text-stone-200">
                <HardDrive className="w-4 h-4 text-stone-400" />
                <span>Aus Google Drive</span>
              </div>
              {useClassicPicker ? (
                <>
                  <DriveFolderPicker onPick={addFromClassicPicker} label="Foto oder Video aus Drive" multiple />
                  <button
                    type="button"
                    onClick={() => setUseClassicPicker(false)}
                    className="text-xs text-stone-500 hover:text-stone-300 underline transition-colors"
                  >
                    Google Picker probieren
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={pickFromDrive}
                  disabled={pickingMedia}
                  className="w-full text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors disabled:opacity-50"
                >
                  {pickingMedia ? 'Lädt …' : 'Fotos/Videos durchsuchen …'}
                </button>
              )}
              {pickerError && (
                <p className="text-xs text-red-400">
                  Google Picker: {pickerError} — einfache Auswahl wird stattdessen verwendet.
                </p>
              )}
            </div>

            <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm text-stone-200">
                <Upload className="w-4 h-4 text-stone-400" />
                <span>Vom PC hochladen</span>
              </div>
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
                disabled={uploadingMedia}
                onChange={(e) => uploadLocalFiles(e.target.files)}
                className="block w-full text-xs text-stone-400 file:mr-2 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-stone-100 file:text-stone-900 hover:file:bg-white file:cursor-pointer cursor-pointer"
              />
              {uploadingMedia && <p className="text-xs text-stone-400">Lädt hoch …</p>}
              {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}
              {gallery.media_folder && (
                <p className="text-[11px] text-stone-600 truncate" title={gallery.media_folder}>
                  Ordner: {gallery.media_folder}
                </p>
              )}
            </div>
          </div>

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
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder={mediaType === 'video' ? 'Video-URL' : 'Bild-URL'}
              required
              className="modal-input"
            />
            {mediaType === 'video' && (
              <input
                value={posterUrl}
                onChange={(e) => setPosterUrl(e.target.value)}
                placeholder="Vorschaubild/Poster-URL (optional)"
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
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs text-stone-400">
                  <Stamp className="w-3.5 h-3.5" />
                  <span>Wasserzeichen:</span>
                  <button onClick={() => setAllWatermark(true)} className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 transition-colors">
                    Alle
                  </button>
                  <button onClick={() => setAllWatermark(false)} className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 transition-colors">
                    Keine
                  </button>
                </div>
                {!watermarkConfigured && (
                  <p className="text-xs text-amber-400">
                    Noch kein Wasserzeichen konfiguriert — Admin-Tab „Wasserzeichen".
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-stone-400">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.size === photos.length}
                    onChange={toggleSelectAll}
                    className="accent-stone-300"
                  />
                  {selected.size > 0 ? `${selected.size} ausgewählt` : 'Alle auswählen'}
                </label>
                {selected.size > 0 && (
                  <button
                    onClick={deleteSelected}
                    disabled={deletingSelected}
                    className="flex items-center gap-1.5 text-red-400 hover:text-red-300 disabled:opacity-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {deletingSelected ? 'Löscht …' : `Ausgewählte löschen (${selected.size})`}
                  </button>
                )}
              </div>

              {photos.map((photo, idx) => (
                <div key={photo.id} className="flex items-center gap-3 bg-white/[0.02] border border-white/5 rounded-lg p-3">
                  <input
                    type="checkbox"
                    checked={selected.has(photo.id)}
                    onChange={() => toggleSelected(photo.id)}
                    className="accent-stone-300 flex-shrink-0"
                  />
                  <img src={photo.preview_url} alt="" className="w-14 h-14 rounded object-cover flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      {photo.media_type === 'video' && <Video className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />}
                      {photo.drive_synced && (
                        <span title="Aus einem verknüpften Drive-Ordner synchronisiert" className="flex-shrink-0">
                          <HardDrive className="w-3.5 h-3.5 text-stone-500" />
                        </span>
                      )}
                      <p className="text-sm text-stone-200 truncate">{photo.title || 'Ohne Titel'}</p>
                    </div>
                    <p className="text-xs text-stone-500 truncate">{photo.preview_url}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {photo.media_type !== 'video' && (
                      <button
                        onClick={() => toggleWatermark(photo)}
                        title="Wasserzeichen für dieses Foto"
                        className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
                          photo.watermark_enabled ? 'text-amber-400 bg-amber-400/10' : 'text-stone-500 hover:bg-white/5'
                        }`}
                      >
                        <Stamp className="w-4 h-4" />
                      </button>
                    )}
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
