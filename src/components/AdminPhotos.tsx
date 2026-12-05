import { useEffect, useState } from 'react';
import { adminGalleriesApi, driveApi, siteSettingsApi } from '@/lib/api';
import type { Gallery, GalleryPhoto, GalleryDriveFolder, GallerySection } from '@/lib/api';
import { X, Plus, Trash2, ArrowUp, ArrowDown, HardDrive, Upload, Video, Image, Stamp, FolderOpen, RefreshCw, GripVertical, Clock, Film, Folder, Pencil, Check } from 'lucide-react';
import { captureVideoFrame } from '@/lib/videoPoster';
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
  const [uploadStatus, setUploadStatus] = useState('');
  // Drag & drop reordering (desktop; the arrow buttons stay for touch).
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderResult, setOrderResult] = useState('');
  const [posterProgress, setPosterProgress] = useState<string>('');
  // Optional folders ("Ordner") inside this gallery.
  const [sections, setSections] = useState<GallerySection[]>([]);
  const [newSectionName, setNewSectionName] = useState('');
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingSectionName, setEditingSectionName] = useState('');
  const [sectionError, setSectionError] = useState('');
  // Folder that newly added media (upload, Drive, URL, linked Drive folder)
  // goes into; '' = no folder.
  const [targetSection, setTargetSection] = useState('');
  const targetSectionId = sections.some((s) => s.id === targetSection) ? targetSection : null;

  // A video "has no poster" when its preview_url is just the video file
  // itself (local uploads before posters existed, Drive/URL videos).
  const lacksPoster = (p: GalleryPhoto) =>
    p.media_type === 'video' && (p.preview_url === p.original_url || p.preview_url === p.video_url);
  const videosWithoutPoster = photos.filter(lacksPoster);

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

  const refreshSections = async () => {
    try {
      setSections(await adminGalleriesApi.sections(gallery.id));
    } catch {
      setSections([]);
    }
  };

  useEffect(() => {
    refreshSections();
  }, [gallery.id]);

  const sectionCount = (id: string) => photos.filter((p) => p.section_id === id).length;

  const createSection = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newSectionName.trim();
    if (!name) return;
    setSectionError('');
    try {
      await adminGalleriesApi.createSection(gallery.id, name);
      setNewSectionName('');
      await refreshSections();
    } catch (err) {
      setSectionError(err instanceof Error ? err.message : 'Ordner konnte nicht angelegt werden.');
    }
  };

  const saveSectionName = async () => {
    const id = editingSectionId;
    const name = editingSectionName.trim();
    setEditingSectionId(null);
    if (!id || !name) return;
    try {
      await adminGalleriesApi.renameSection(gallery.id, id, name);
      await refreshSections();
    } catch (err) {
      setSectionError(err instanceof Error ? err.message : 'Umbenennen fehlgeschlagen.');
    }
  };

  const moveSection = async (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[idx], next[target]] = [next[target], next[idx]];
    setSections(next);
    try {
      setSections(await adminGalleriesApi.reorderSections(gallery.id, next.map((s) => s.id)));
    } catch {
      refreshSections();
    }
  };

  const deleteSection = async (section: GallerySection) => {
    const count = sectionCount(section.id);
    if (
      !confirm(
        `Ordner „${section.name}" löschen?${count > 0 ? ` Die ${count} Datei(en) darin bleiben in der Galerie, nur ohne Ordner.` : ''}`,
      )
    )
      return;
    await adminGalleriesApi.removeSection(gallery.id, section.id);
    await refreshSections();
    await refreshPhotos();
    await refreshDriveFolders();
  };

  const setPhotoSection = async (photo: GalleryPhoto, sectionId: string) => {
    setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, section_id: sectionId || null } : p)));
    try {
      await adminGalleriesApi.updatePhoto(gallery.id, photo.id, { section_id: sectionId || null });
    } catch {
      refreshPhotos();
    }
  };

  const moveSelectedToSection = async (sectionId: string) => {
    if (selected.size === 0) return;
    try {
      const { photos: updated } = await adminGalleriesApi.movePhotosToSection(
        gallery.id,
        Array.from(selected),
        sectionId || null,
      );
      setPhotos(updated);
      setSelected(new Set());
    } catch {
      refreshPhotos();
    }
  };

  const setDriveFolderSection = async (folder: GalleryDriveFolder, sectionId: string) => {
    try {
      await adminGalleriesApi.setDriveFolderSection(gallery.id, folder.id, sectionId || null);
      await refreshDriveFolders();
      await refreshPhotos();
    } catch (err) {
      setFolderActionResult(err instanceof Error ? err.message : 'Ändern fehlgeschlagen.');
    }
  };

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
      section_id: targetSectionId,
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

  // Optimistically shows the new order, then saves it in one request.
  const saveOrder = async (ordered: GalleryPhoto[]) => {
    setPhotos(ordered);
    try {
      const { photos: saved } = await adminGalleriesApi.reorderPhotos(gallery.id, ordered.map((p) => p.id));
      setPhotos(saved);
    } catch {
      refreshPhotos();
    }
  };

  const movePhoto = (photo: GalleryPhoto, direction: 'up' | 'down') => {
    const idx = photos.findIndex((p) => p.id === photo.id);
    const target = direction === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= photos.length) return;
    const next = [...photos];
    [next[idx], next[target]] = [next[target], next[idx]];
    saveOrder(next);
  };

  const dropOn = (targetId: string) => {
    const fromId = dragId;
    setDragId(null);
    setDragOverId(null);
    if (!fromId || fromId === targetId) return;
    const next = photos.filter((p) => p.id !== fromId);
    const moved = photos.find((p) => p.id === fromId);
    const targetIdx = next.findIndex((p) => p.id === targetId);
    if (!moved || targetIdx < 0) return;
    // Dropping onto a row below the dragged one puts it after that row,
    // onto a row above puts it before -- matches what the eye expects.
    const fromIdx = photos.findIndex((p) => p.id === fromId);
    const originalTargetIdx = photos.findIndex((p) => p.id === targetId);
    next.splice(originalTargetIdx > fromIdx ? targetIdx + 1 : targetIdx, 0, moved);
    saveOrder(next);
  };

  const sortByCaptureTime = async () => {
    if (!confirm('Alle Fotos nach Aufnahmezeit (aus den Kameradaten) neu sortieren? Die bisherige Reihenfolge geht dabei verloren.')) return;
    setOrderBusy(true);
    setOrderResult('');
    try {
      const result = await adminGalleriesApi.sortByCaptureTime(gallery.id);
      setPhotos(result.photos);
      setOrderResult(
        result.undated > 0
          ? `Sortiert. ${result.undated} Datei(en) ohne Aufnahmezeit stehen am Ende (in bisheriger Reihenfolge).`
          : 'Nach Aufnahmezeit sortiert.',
      );
    } catch (err) {
      setOrderResult(err instanceof Error ? err.message : 'Sortieren fehlgeschlagen.');
    }
    setOrderBusy(false);
  };

  const generateMissingPosters = async () => {
    const targets = videosWithoutPoster;
    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      setPosterProgress(`Erzeuge Vorschaubild ${i + 1}/${targets.length} …`);
      const video = targets[i];
      const frame = await captureVideoFrame(video.video_url || video.original_url);
      if (!frame) continue;
      try {
        await adminGalleriesApi.setVideoPoster(gallery.id, video.id, frame);
        ok++;
      } catch {
        /* keep going with the rest */
      }
    }
    setPosterProgress(
      ok === targets.length
        ? `${ok} Vorschaubild(er) erzeugt.`
        : `${ok} von ${targets.length} erzeugt — der Rest konnte im Browser nicht gelesen werden (Format/Codec).`,
    );
    refreshPhotos();
  };

  const addDriveFolder = async (folderId: string, folderName: string) => {
    setSyncingFolderId('new');
    setFolderActionResult('');
    try {
      const result = await adminGalleriesApi.addDriveFolder(gallery.id, folderId, folderName, targetSectionId);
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
          section_id: targetSectionId,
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
      section_id: targetSectionId,
    });
    refreshPhotos();
  };

  const uploadLocalFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    setUploadError('');
    try {
      const list = Array.from(files);
      // Grab a still frame from each video first, so it gets a real poster
      // in the gallery grid (see src/lib/videoPoster.ts).
      const posters = new Map<number, Blob>();
      const videoIdx = list.flatMap((f, i) => (f.type.startsWith('video/') ? [i] : []));
      for (let n = 0; n < videoIdx.length; n++) {
        setUploadStatus(`Erzeuge Video-Vorschaubild ${n + 1}/${videoIdx.length} …`);
        const frame = await captureVideoFrame(list[videoIdx[n]]);
        if (frame) posters.set(videoIdx[n], frame);
      }
      setUploadStatus('Lädt hoch …');
      await adminGalleriesApi.uploadMedia(gallery.id, list, posters, targetSectionId);
      refreshPhotos();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
    setUploadStatus('');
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
          {/* Optional folders ("Ordner") inside this gallery -- visitors get
              folder tabs above the grid once at least one has content. */}
          <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm text-stone-200">
              <Folder className="w-4 h-4 text-stone-400" />
              <span>Ordner</span>
              <span className="text-xs text-stone-500">(optional)</span>
            </div>
            {sections.length === 0 ? (
              <p className="text-xs text-stone-500">
                Ohne Ordner zeigt die Galerie alle Fotos und Videos zusammen. Lege Ordner an (z. B. „Trauung",
                „Feier", „Videos"), um sie für Besucher in Tabs aufzuteilen.
              </p>
            ) : (
              <div className="space-y-1.5">
                {sections.map((section, idx) => (
                  <div
                    key={section.id}
                    className="flex items-center justify-between gap-3 bg-white/[0.02] border border-white/5 rounded-md px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-2 text-sm text-stone-200">
                      <Folder className="w-4 h-4 text-stone-400 flex-shrink-0" />
                      {editingSectionId === section.id ? (
                        <input
                          autoFocus
                          value={editingSectionName}
                          onChange={(e) => setEditingSectionName(e.target.value)}
                          onBlur={saveSectionName}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              saveSectionName();
                            }
                            if (e.key === 'Escape') setEditingSectionId(null);
                          }}
                          className="modal-input !py-1 text-sm"
                          aria-label="Ordnername"
                        />
                      ) : (
                        <>
                          <span className="truncate">{section.name}</span>
                          <span className="text-xs text-stone-500 flex-shrink-0">{sectionCount(section.id)}</span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {editingSectionId === section.id ? (
                        <button
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={saveSectionName}
                          title="Speichern"
                          className="w-8 h-8 rounded flex items-center justify-center text-stone-300 hover:bg-white/5 transition-colors"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingSectionId(section.id);
                            setEditingSectionName(section.name);
                          }}
                          title="Umbenennen"
                          className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => moveSection(idx, -1)}
                        disabled={idx === 0}
                        title="Nach oben"
                        className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => moveSection(idx, 1)}
                        disabled={idx === sections.length - 1}
                        title="Nach unten"
                        className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => deleteSection(section)}
                        title="Ordner löschen (Fotos bleiben erhalten)"
                        className="w-8 h-8 rounded flex items-center justify-center text-red-400 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={createSection} className="flex gap-2">
              <input
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                placeholder="Neuer Ordner, z. B. „Trauung“"
                maxLength={100}
                className="modal-input flex-1"
              />
              <button
                type="submit"
                disabled={!newSectionName.trim()}
                className="flex items-center gap-1.5 text-xs bg-white/5 border border-white/10 text-stone-200 px-3 py-2 rounded-md hover:bg-white/10 transition-colors disabled:opacity-40 flex-shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Anlegen
              </button>
            </form>
            {sectionError && <p className="text-xs text-red-400">{sectionError}</p>}
            {sections.length > 0 && (
              <label className="flex items-center gap-2 flex-wrap text-xs text-stone-400 pt-1">
                <span>Neue Fotos/Videos landen in:</span>
                <select
                  value={targetSectionId ?? ''}
                  onChange={(e) => setTargetSection(e.target.value)}
                  className="bg-[#1a1a1a] border border-white/10 rounded-md px-2 py-1.5 text-stone-200"
                >
                  <option value="">Kein Ordner</option>
                  {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                  ))}
                </select>
                <span className="text-stone-600">(gilt für Upload, Drive, URL und neu verknüpfte Drive-Ordner)</span>
              </label>
            )}
          </div>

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
                        {sections.length > 0 && (
                          <label className="flex items-center gap-1.5 text-[11px] text-stone-500 mt-1">
                            <Folder className="w-3 h-3" /> Ziel-Ordner:
                            <select
                              value={folder.section_id ?? ''}
                              onChange={(e) => setDriveFolderSection(folder, e.target.value)}
                              disabled={syncingFolderId !== null}
                              className="bg-[#1a1a1a] border border-white/10 rounded px-1.5 py-0.5 text-stone-300"
                            >
                              <option value="">Kein Ordner</option>
                              {sections.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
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
              {uploadingMedia && <p className="text-xs text-stone-400">{uploadStatus || 'Lädt hoch …'}</p>}
              {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}
              {gallery.media_folder && (
                <p className="text-[11px] text-stone-600 truncate" title={gallery.media_folder}>
                  Speicherort: {gallery.media_folder}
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

              <div className="flex items-center gap-2 flex-wrap text-xs text-stone-400">
                <button
                  onClick={sortByCaptureTime}
                  disabled={orderBusy}
                  title="Liest die Aufnahmezeit aus den Kameradaten (EXIF bzw. Google Drive)"
                  className="flex items-center gap-1.5 px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-50 transition-colors"
                >
                  <Clock className="w-3.5 h-3.5" />
                  {orderBusy ? 'Sortiert …' : 'Nach Aufnahmezeit sortieren'}
                </button>
                {videosWithoutPoster.length > 0 && (
                  <button
                    onClick={generateMissingPosters}
                    disabled={posterProgress.endsWith('…')}
                    className="flex items-center gap-1.5 px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-50 transition-colors"
                  >
                    <Film className="w-3.5 h-3.5" />
                    Video-Vorschaubilder erzeugen ({videosWithoutPoster.length})
                  </button>
                )}
                <span className="text-stone-600 hidden md:inline">· Reihenfolge per Ziehen am ⋮⋮-Griff ändern</span>
              </div>
              {(orderResult || posterProgress) && (
                <p className="text-xs text-stone-400">{[orderResult, posterProgress].filter(Boolean).join(' ')}</p>
              )}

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
                {selected.size > 0 && sections.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) moveSelectedToSection(e.target.value === '__none__' ? '' : e.target.value);
                    }}
                    className="bg-[#1a1a1a] border border-white/10 rounded-md px-2 py-1 text-stone-200"
                    aria-label="Ausgewählte in Ordner verschieben"
                  >
                    <option value="">In Ordner verschieben …</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                    <option value="__none__">Aus Ordner entfernen</option>
                  </select>
                )}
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
                <div
                  key={photo.id}
                  draggable
                  onDragStart={(e) => {
                    setDragId(photo.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    if (dragOverId !== photo.id) setDragOverId(photo.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    dropOn(photo.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDragOverId(null);
                  }}
                  className={`flex items-center gap-3 bg-white/[0.02] border rounded-lg p-3 transition-colors ${
                    dragOverId === photo.id && dragId !== photo.id
                      ? 'border-stone-300/60 bg-white/[0.06]'
                      : 'border-white/5'
                  } ${dragId === photo.id ? 'opacity-40' : ''}`}
                >
                  <GripVertical
                    className="w-4 h-4 text-stone-600 flex-shrink-0 cursor-grab active:cursor-grabbing hidden md:block"
                    aria-label="Ziehen zum Sortieren"
                  />
                  <input
                    type="checkbox"
                    checked={selected.has(photo.id)}
                    onChange={() => toggleSelected(photo.id)}
                    className="accent-stone-300 flex-shrink-0"
                  />
                  {lacksPoster(photo) ? (
                    <div
                      title="Noch kein Vorschaubild"
                      className="w-14 h-14 rounded bg-white/5 flex items-center justify-center flex-shrink-0"
                    >
                      <Video className="w-5 h-5 text-stone-500" />
                    </div>
                  ) : (
                    <img
                      src={photo.preview_url}
                      alt=""
                      draggable={false}
                      className="w-14 h-14 rounded object-cover flex-shrink-0"
                    />
                  )}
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
                    {sections.length > 0 ? (
                      <select
                        value={photo.section_id && sections.some((s) => s.id === photo.section_id) ? photo.section_id : ''}
                        onChange={(e) => setPhotoSection(photo, e.target.value)}
                        className="mt-1 max-w-full bg-[#1a1a1a] border border-white/10 rounded px-1.5 py-0.5 text-xs text-stone-300"
                        aria-label="Ordner"
                      >
                        <option value="">Kein Ordner</option>
                        {sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-xs text-stone-500 truncate">{photo.preview_url}</p>
                    )}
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
