import { useEffect, useRef, useState } from 'react';
import type { DragEvent, MouseEvent } from 'react';
import { adminGalleriesApi, driveApi, siteSettingsApi } from '@/lib/api';
import type { Gallery, GalleryPhoto, GalleryDriveFolder, GallerySection } from '@/lib/api';
import {
  X,
  Plus,
  Trash2,
  HardDrive,
  Upload,
  Video,
  Image,
  Stamp,
  FolderOpen,
  RefreshCw,
  Clock,
  Film,
  Folder,
  FolderPlus,
  Pencil,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Layers,
  Inbox,
  Link2,
  Music,
  ImagePlus,
} from 'lucide-react';
import { AudioArtwork } from '@/components/AudioCover';
import { AudioCoverDialog } from '@/components/AudioCoverDialog';
import { VideoPosterDialog } from '@/components/VideoPosterDialog';
import { AUDIO_ACCEPT, isAudioFile } from '@/lib/media';
import { captureVideoFrame } from '@/lib/videoPoster';
import { isWatermarkConfigured } from '@/lib/watermark';
import { openMediaPicker } from '@/lib/googleDrivePicker';
import { DriveFolderPicker } from '@/components/DriveFolderPicker';

// Pseudo-folders of the folder bar: everything, and "not in any folder".
const ALL = '__all__';
const NONE = '__none__';
const NEW = '__new__';

type DragState = { kind: 'photo'; id: string } | { kind: 'folder'; id: string } | null;

const isFileDrag = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
const isMediaFile = (f: File) => f.type.startsWith('image/') || f.type.startsWith('video/') || isAudioFile(f);

/** A "3 Dateien" pill as the drag image when several photos are dragged at once. */
function setCountDragImage(e: DragEvent, count: number) {
  if (count < 2) return;
  const el = document.createElement('div');
  el.textContent = `${count} Dateien`;
  Object.assign(el.style, {
    position: 'fixed',
    top: '-1000px',
    left: '-1000px',
    padding: '6px 14px',
    background: '#f5f5f4',
    color: '#1c1917',
    borderRadius: '999px',
    font: '600 13px system-ui, sans-serif',
  });
  document.body.appendChild(el);
  e.dataTransfer.setDragImage(el, 14, 14);
  setTimeout(() => el.remove(), 0);
}

/**
 * "Fotos & Videos verwalten" for one gallery.
 *
 * Built around the gallery's optional folders ("Ordner"): a folder bar stays
 * pinned at the top of the dialog (Alle · each folder · Ohne Ordner · + Neuer
 * Ordner) and every chip is a drop target --
 *  - drag a photo (or the whole selection) onto a folder to move it there,
 *    onto "+ Neuer Ordner" to create a folder and move it in one go;
 *  - drag files from the PC onto a folder to upload straight into it, or
 *    onto the grid to upload into the folder that's open;
 *  - drag a folder chip onto another one to reorder folders.
 * Clicking a chip opens that folder: the grid shows only its contents, and
 * everything added from then on (upload, Drive, link, newly linked Drive
 * folder) lands in it. Within the grid, drag a tile before/after another to
 * reorder (the whole selection moves along when a selected tile is dragged).
 * Touch devices without drag & drop: tap tiles to select, then "In Ordner
 * verschieben", and the ‹ › arrows to reorder.
 */
export function AdminPhotos({ gallery, onClose }: { gallery: Gallery; onClose: () => void }) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  // Audio entry whose cover dialog is open.
  const [coverFor, setCoverFor] = useState<GalleryPhoto | null>(null);
  const [posterFor, setPosterFor] = useState<GalleryPhoto | null>(null);
  const [loading, setLoading] = useState(true);
  const [sections, setSections] = useState<GallerySection[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>(ALL);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lastClicked = useRef<string | null>(null);
  const [deletingSelected, setDeletingSelected] = useState(false);

  // Drag & drop
  const [drag, setDrag] = useState<DragState>(null);
  const [dragOverTile, setDragOverTile] = useState<{ id: string; before: boolean } | null>(null);
  const [dragOverChip, setDragOverChip] = useState<string | null>(null);
  const [fileOverGrid, setFileOverGrid] = useState(false);

  // Folder bar editing
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  // Short feedback line in the pinned header ("3 Dateien → „Trauung"").
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef<number | undefined>(undefined);
  const flash = (text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 3500);
  };

  // Sources
  const [showSources, setShowSources] = useState(false);
  const [title, setTitle] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video' | 'audio'>('photo');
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
  // The classic folder-tree picker is the default (only needs the OAuth
  // connection, no separate API key) — the native Google Picker is opt-in.
  const [useClassicPicker, setUseClassicPicker] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const [watermarkConfigured, setWatermarkConfigured] = useState(true);
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderResult, setOrderResult] = useState('');
  const [posterProgress, setPosterProgress] = useState('');

  // ---------------------------------------------------------------- derived
  const sectionIds = new Set(sections.map((s) => s.id));
  const folderOf = (p: GalleryPhoto) => (p.section_id && sectionIds.has(p.section_id) ? p.section_id : null);
  const currentFolder =
    activeFolder === ALL || (activeFolder === NONE && sections.length > 0) || sectionIds.has(activeFolder)
      ? activeFolder
      : ALL;
  const currentSection = sections.find((s) => s.id === currentFolder) ?? null;
  const visible =
    currentFolder === ALL
      ? photos
      : currentFolder === NONE
        ? photos.filter((p) => !folderOf(p))
        : photos.filter((p) => p.section_id === currentFolder);
  const countIn = (folder: string) =>
    folder === ALL ? photos.length : folder === NONE ? photos.filter((p) => !folderOf(p)).length : photos.filter((p) => p.section_id === folder).length;
  // Where newly added media goes: the open folder (or none).
  const targetSectionId = currentSection?.id ?? null;
  const targetLabel = currentSection
    ? `Ordner „${currentSection.name}"`
    : sections.length > 0
      ? 'die Galerie (ohne Ordner)'
      : 'die Galerie';
  const folderName = (id: string | null) => (id ? sections.find((s) => s.id === id)?.name ?? 'Ordner' : 'Ohne Ordner');

  // A video "has no poster" when its preview_url is just the video file
  // itself (local uploads before posters existed, Drive/URL videos).
  const lacksPoster = (p: GalleryPhoto) =>
    p.media_type === 'video' && (p.preview_url === p.original_url || p.preview_url === p.video_url);
  const videosWithoutPoster = photos.filter(lacksPoster);

  // ------------------------------------------------------------------ data
  useEffect(() => {
    siteSettingsApi.get().then((s) => setWatermarkConfigured(isWatermarkConfigured(s))).catch(() => setWatermarkConfigured(true));
  }, []);

  // Used after every mutation -- deliberately does NOT touch `loading`,
  // which would collapse the (possibly long) grid to a placeholder and back
  // on every click, jumping the scrollable dialog back to the top.
  const refreshPhotos = async () => {
    try {
      setPhotos(await adminGalleriesApi.photos(gallery.id));
    } catch {
      setPhotos([]);
    }
  };
  const refreshSections = async () => {
    try {
      setSections(await adminGalleriesApi.sections(gallery.id));
    } catch {
      setSections([]);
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
    setLoading(true);
    setSelected(new Set());
    setActiveFolder(ALL);
    Promise.all([refreshPhotos(), refreshSections()]).finally(() => setLoading(false));
    setLoadingDriveFolders(true);
    refreshDriveFolders().finally(() => setLoadingDriveFolders(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gallery.id]);

  // Safety net: a drag that ends outside any drop zone (Esc, dropped on the
  // backdrop) must not leave highlight state behind.
  useEffect(() => {
    const clear = () => {
      setDrag(null);
      setDragOverTile(null);
      setDragOverChip(null);
      setFileOverGrid(false);
    };
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, []);

  // --------------------------------------------------------------- folders
  const openFolder = (folder: string) => {
    setActiveFolder(folder);
    setSelected(new Set());
    setRenaming(false);
  };

  const createFolder = async (name: string): Promise<GallerySection | null> => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const created = await adminGalleriesApi.createSection(gallery.id, trimmed);
      await refreshSections();
      return created;
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Ordner konnte nicht angelegt werden.');
      return null;
    }
  };

  const submitNewFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await createFolder(newFolderName);
    if (!created) return;
    setNewFolderName('');
    setCreatingFolder(false);
    openFolder(created.id);
    flash(`Ordner „${created.name}" angelegt — zieh Fotos darauf oder lade direkt hinein hoch.`);
  };

  const saveRename = async () => {
    const name = renameValue.trim();
    setRenaming(false);
    if (!currentSection || !name || name === currentSection.name) return;
    try {
      await adminGalleriesApi.renameSection(gallery.id, currentSection.id, name);
      await refreshSections();
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Umbenennen fehlgeschlagen.');
    }
  };

  const saveFolderOrder = async (ordered: GallerySection[]) => {
    setSections(ordered);
    try {
      setSections(await adminGalleriesApi.reorderSections(gallery.id, ordered.map((s) => s.id)));
    } catch {
      refreshSections();
    }
  };

  const shiftFolder = (id: string, delta: -1 | 1) => {
    const idx = sections.findIndex((s) => s.id === id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[idx], next[target]] = [next[target], next[idx]];
    saveFolderOrder(next);
  };

  const deleteFolder = async (section: GallerySection) => {
    const count = countIn(section.id);
    if (
      !confirm(
        `Ordner „${section.name}" löschen?${count > 0 ? `\n\nDie ${count} Datei(en) darin werden NICHT gelöscht — sie bleiben in der Galerie, nur ohne Ordner.` : ''}`,
      )
    )
      return;
    await adminGalleriesApi.removeSection(gallery.id, section.id);
    openFolder(ALL);
    await Promise.all([refreshSections(), refreshPhotos(), refreshDriveFolders()]);
  };

  /** Moves photos into a folder (null = out of every folder), optimistically. */
  const moveToFolder = async (ids: string[], sectionId: string | null, name = folderName(sectionId)) => {
    const changed = ids.filter((id) => (photos.find((p) => p.id === id)?.section_id ?? null) !== sectionId);
    if (changed.length === 0) {
      flash(`Schon in „${name}".`);
      return;
    }
    const idSet = new Set(changed);
    setPhotos((prev) => prev.map((p) => (idSet.has(p.id) ? { ...p, section_id: sectionId } : p)));
    setSelected(new Set());
    try {
      const { photos: updated } = await adminGalleriesApi.movePhotosToSection(gallery.id, changed, sectionId);
      setPhotos(updated);
      flash(`${changed.length} Datei(en) → „${name}"`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Verschieben fehlgeschlagen.');
      refreshPhotos();
    }
  };

  const setDriveFolderSection = async (folder: GalleryDriveFolder, sectionId: string) => {
    try {
      await adminGalleriesApi.setDriveFolderSection(gallery.id, folder.id, sectionId || null);
      await Promise.all([refreshDriveFolders(), refreshPhotos()]);
    } catch (err) {
      setFolderActionResult(err instanceof Error ? err.message : 'Ändern fehlgeschlagen.');
    }
  };

  // ------------------------------------------------------------- selection
  const clickTile = (e: MouseEvent, photo: GalleryPhoto) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (e.shiftKey && lastClicked.current) {
        // Shift-click: select the whole range in the visible grid.
        const a = visible.findIndex((p) => p.id === lastClicked.current);
        const b = visible.findIndex((p) => p.id === photo.id);
        if (a >= 0 && b >= 0) {
          visible.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((p) => next.add(p.id));
          return next;
        }
      }
      if (next.has(photo.id)) next.delete(photo.id);
      else next.add(photo.id);
      return next;
    });
    lastClicked.current = photo.id;
  };

  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));
  const toggleSelectAll = () => setSelected(allVisibleSelected ? new Set() : new Set(visible.map((p) => p.id)));

  /** The ids a drag of `id` carries: the whole selection if it's part of it. */
  const dragIdsFor = (id: string) =>
    selected.has(id) ? photos.filter((p) => selected.has(p.id)).map((p) => p.id) : [id];

  // ---------------------------------------------------------------- order
  const saveOrder = async (ordered: GalleryPhoto[]) => {
    setPhotos(ordered);
    try {
      const { photos: saved } = await adminGalleriesApi.reorderPhotos(gallery.id, ordered.map((p) => p.id));
      setPhotos(saved);
    } catch {
      refreshPhotos();
    }
  };

  /** Puts `ids` (as a block, in their current order) right before/after `targetId`. */
  const placeBlock = (ids: string[], targetId: string, before: boolean) => {
    if (ids.includes(targetId)) return;
    const idSet = new Set(ids);
    const moving = photos.filter((p) => idSet.has(p.id));
    const rest = photos.filter((p) => !idSet.has(p.id));
    let idx = rest.findIndex((p) => p.id === targetId);
    if (idx < 0) return;
    if (!before) idx += 1;
    rest.splice(idx, 0, ...moving);
    saveOrder(rest);
  };

  /** Touch fallback: swap with the visible neighbour. */
  const nudge = (photo: GalleryPhoto, delta: -1 | 1) => {
    const idx = visible.findIndex((p) => p.id === photo.id);
    const neighbour = visible[idx + delta];
    if (neighbour) placeBlock([photo.id], neighbour.id, delta < 0);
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

  // ------------------------------------------------------- photo actions
  const deletePhoto = async (photo: GalleryPhoto) => {
    if (!confirm(`„${photo.title || 'Ohne Titel'}" entfernen?`)) return;
    await adminGalleriesApi.removePhoto(gallery.id, photo.id);
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(photo.id);
      return next;
    });
    refreshPhotos();
  };

  const deleteSelected = async () => {
    if (selected.size === 0 || deletingSelected) return;
    if (!confirm(`${selected.size} Datei(en) wirklich aus der Galerie entfernen?`)) return;
    setDeletingSelected(true);
    try {
      await adminGalleriesApi.removePhotos(gallery.id, Array.from(selected));
      setSelected(new Set());
      await refreshPhotos();
    } finally {
      setDeletingSelected(false);
    }
  };

  const toggleWatermark = async (photo: GalleryPhoto) => {
    setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, watermark_enabled: !p.watermark_enabled } : p)));
    await adminGalleriesApi.updatePhoto(gallery.id, photo.id, { watermark_enabled: !photo.watermark_enabled });
    refreshPhotos();
  };

  const setAllWatermark = async (enabled: boolean) => {
    await adminGalleriesApi.setPhotosWatermark(gallery.id, enabled);
    refreshPhotos();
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

  // --------------------------------------------------------------- adding
  const uploadLocalFiles = async (input: FileList | File[] | null, sectionId: string | null = targetSectionId) => {
    const all = input ? Array.from(input) : [];
    const list = all.filter(isMediaFile);
    if (all.length > 0 && list.length < all.length) {
      flash(`${all.length - list.length} Datei(en) übersprungen (keine Fotos/Videos/Audio).`);
    }
    if (list.length === 0) return;
    const where = sectionId ? `„${folderName(sectionId)}"` : sections.length > 0 ? 'ohne Ordner' : 'die Galerie';
    setUploadingMedia(true);
    setUploadError('');
    try {
      // Grab a still frame from each video first, so it gets a real poster
      // in the gallery grid (see src/lib/videoPoster.ts).
      const posters = new Map<number, Blob>();
      const videoIdx = list.flatMap((f, i) => (f.type.startsWith('video/') ? [i] : []));
      for (let n = 0; n < videoIdx.length; n++) {
        setUploadStatus(`Erzeuge Video-Vorschaubild ${n + 1}/${videoIdx.length} …`);
        const frame = await captureVideoFrame(list[videoIdx[n]]);
        if (frame) posters.set(videoIdx[n], frame);
      }
      setUploadStatus(`Lädt ${list.length} Datei(en) hoch → ${where} …`);
      const result = await adminGalleriesApi.uploadMedia(gallery.id, list, posters, sectionId);
      await refreshPhotos();
      flash(`${result.inserted} Datei(en) hochgeladen → ${where}`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
    setUploadStatus('');
    setUploadingMedia(false);
    if (fileInput.current) fileInput.current.value = '';
  };

  const addPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaUrl) return;
    setAdding(true);
    // One URL is enough — for a photo it's both the preview and the full
    // original; for a video, the optional poster falls back to the video
    // itself if left blank (matches how Drive/local uploads already work).
    await adminGalleriesApi.addPhoto(gallery.id, {
      title: title || '',
      preview_url: mediaType !== 'photo' ? posterUrl || mediaUrl : mediaUrl,
      original_url: mediaUrl,
      video_url: mediaType !== 'photo' ? mediaUrl : null,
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
      // back to the classic folder-tree picker instead of erroring out.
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

  const addDriveFolder = async (folderId: string, name: string) => {
    setSyncingFolderId('new');
    setFolderActionResult('');
    try {
      const result = await adminGalleriesApi.addDriveFolder(gallery.id, folderId, name, targetSectionId);
      setFolderActionResult(
        result.error
          ? `Ordner verknüpft, aber erster Sync fehlgeschlagen: ${result.error}`
          : `Ordner verknüpft — ${result.inserted} neue Medien.`,
      );
      setShowFolderPicker(false);
      await Promise.all([refreshDriveFolders(), refreshPhotos()]);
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
      await Promise.all([refreshDriveFolders(), refreshPhotos()]);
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
    await Promise.all([refreshDriveFolders(), refreshPhotos()]);
    setSyncingFolderId(null);
  };

  const removeDriveFolder = async (folder: GalleryDriveFolder) => {
    if (!confirm(`Ordner "${folder.folder_name || folder.folder_id}" abmelden? Die daraus importierten Fotos werden mit entfernt.`)) return;
    setSyncingFolderId(folder.id);
    try {
      await adminGalleriesApi.removeDriveFolder(gallery.id, folder.id);
      await Promise.all([refreshDriveFolders(), refreshPhotos()]);
    } finally {
      setSyncingFolderId(null);
    }
  };

  // ------------------------------------------------------ drag & drop: chips
  /** Can whatever is being dragged right now be dropped on this chip? */
  const chipAccepts = (chip: string, e: DragEvent) => {
    if (isFileDrag(e)) return chip !== NEW;
    if (drag?.kind === 'photo') return chip !== ALL;
    if (drag?.kind === 'folder') return sectionIds.has(chip) && chip !== drag.id;
    return false;
  };

  const chipDragProps = (chip: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!chipAccepts(chip, e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dragOverChip !== chip) setDragOverChip(chip);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverChip((c) => (c === chip ? null : c));
    },
    onDrop: async (e: DragEvent) => {
      if (!chipAccepts(chip, e)) return;
      e.preventDefault();
      e.stopPropagation();
      const current = drag;
      setDrag(null);
      setDragOverChip(null);
      setDragOverTile(null);
      setFileOverGrid(false);
      const sectionId = sectionIds.has(chip) ? chip : null;
      if (isFileDrag(e)) {
        uploadLocalFiles(e.dataTransfer.files, sectionId);
        return;
      }
      if (current?.kind === 'photo') {
        const ids = dragIdsFor(current.id);
        if (chip === NEW) {
          const name = window.prompt(`Name des neuen Ordners für ${ids.length} Datei(en):`);
          const created = name ? await createFolder(name) : null;
          if (created) moveToFolder(ids, created.id, created.name);
          return;
        }
        moveToFolder(ids, sectionId);
        return;
      }
      if (current?.kind === 'folder' && sectionId) {
        const moving = sections.find((s) => s.id === current.id);
        if (!moving) return;
        const rest = sections.filter((s) => s.id !== current.id);
        rest.splice(rest.findIndex((s) => s.id === sectionId), 0, moving);
        saveFolderOrder(rest);
      }
    },
  });

  const chipClass = (chip: string, active: boolean) =>
    `flex-shrink-0 flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm transition-all ${
      dragOverChip === chip
        ? 'border-amber-300 bg-amber-300/15 text-amber-100 scale-105'
        : active
          ? 'border-stone-100 bg-stone-100 text-stone-900'
          : drag?.kind === 'photo' && chip !== ALL
            ? 'border-dashed border-stone-400/60 text-stone-200'
            : 'border-white/15 text-stone-300 hover:border-white/30 hover:text-white'
    }`;

  // -------------------------------------------------- drag & drop: grid area
  const gridDragProps = {
    onDragOver: (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!fileOverGrid) setFileOverGrid(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setFileOverGrid(false);
    },
    onDrop: (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      setFileOverGrid(false);
      uploadLocalFiles(e.dataTransfer.files);
    },
  };

  // ------------------------------------------------------------------ render
  const busyLine = uploadStatus || notice;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div
        className="bg-[#111] border border-white/10 rounded-2xl max-w-5xl w-full max-h-[94vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        // A file dropped next to a drop zone must not make the browser
        // navigate away to that file.
        onDragOver={(e) => isFileDrag(e) && e.preventDefault()}
        onDrop={(e) => isFileDrag(e) && e.preventDefault()}
      >
        {/* Pinned header: title + folder bar (always reachable as a drop target while scrolling the grid) */}
        <div className="sticky top-0 z-20 bg-[#111]/95 backdrop-blur border-b border-white/10">
          <div className="px-4 sm:px-6 pt-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-light tracking-wide">Fotos & Videos verwalten</h2>
              <p className="text-xs text-stone-400 truncate">{gallery.name}</p>
            </div>
            <button onClick={onClose} className="text-stone-400 hover:text-white" aria-label="Schließen">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-4 sm:px-6 pt-3 pb-2 flex items-center gap-2 overflow-x-auto" role="tablist" aria-label="Ordner">
            <button
              role="tab"
              aria-selected={currentFolder === ALL}
              onClick={() => openFolder(ALL)}
              className={chipClass(ALL, currentFolder === ALL)}
              {...chipDragProps(ALL)}
            >
              <Layers className="w-3.5 h-3.5" /> Alle <span className="opacity-60">{countIn(ALL)}</span>
            </button>

            {sections.map((s) =>
              renaming && currentFolder === s.id ? (
                <input
                  key={s.id}
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={saveRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveRename();
                    if (e.key === 'Escape') setRenaming(false);
                  }}
                  maxLength={100}
                  aria-label="Ordnername"
                  className="flex-shrink-0 w-40 rounded-full border border-stone-300 bg-[#1a1a1a] px-3.5 py-2 text-sm text-white outline-none"
                />
              ) : (
                <button
                  key={s.id}
                  role="tab"
                  aria-selected={currentFolder === s.id}
                  draggable
                  onDragStart={(e) => {
                    setDrag({ kind: 'folder', id: s.id });
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', s.name);
                  }}
                  onDragEnd={() => setDrag(null)}
                  onClick={() => openFolder(s.id)}
                  onDoubleClick={() => {
                    openFolder(s.id);
                    setRenameValue(s.name);
                    setRenaming(true);
                  }}
                  title="Klicken zum Öffnen · Fotos hierher ziehen zum Verschieben · Doppelklick zum Umbenennen"
                  className={`${chipClass(s.id, currentFolder === s.id)} ${drag?.kind === 'folder' && drag.id === s.id ? 'opacity-40' : ''}`}
                  {...chipDragProps(s.id)}
                >
                  <Folder className="w-3.5 h-3.5" /> {s.name} <span className="opacity-60">{countIn(s.id)}</span>
                </button>
              ),
            )}

            {sections.length > 0 && (
              <button
                role="tab"
                aria-selected={currentFolder === NONE}
                onClick={() => openFolder(NONE)}
                title="Fotos, die in keinem Ordner sind"
                className={chipClass(NONE, currentFolder === NONE)}
                {...chipDragProps(NONE)}
              >
                <Inbox className="w-3.5 h-3.5" /> Ohne Ordner <span className="opacity-60">{countIn(NONE)}</span>
              </button>
            )}

            {creatingFolder ? (
              <form onSubmit={submitNewFolder} className="flex-shrink-0 flex items-center gap-1">
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && setCreatingFolder(false)}
                  onBlur={() => !newFolderName.trim() && setCreatingFolder(false)}
                  placeholder="Ordnername"
                  maxLength={100}
                  className="w-40 rounded-full border border-stone-300 bg-[#1a1a1a] px-3.5 py-2 text-sm text-white outline-none"
                />
                <button
                  type="submit"
                  className="w-9 h-9 rounded-full bg-stone-100 text-stone-900 flex items-center justify-center"
                  aria-label="Ordner anlegen"
                >
                  <Check className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <button
                onClick={() => setCreatingFolder(true)}
                title="Neuen Ordner anlegen — oder Fotos hierher ziehen, um sie in einen neuen Ordner zu packen"
                className={`${chipClass(NEW, false)} border-dashed`}
                {...chipDragProps(NEW)}
              >
                <FolderPlus className="w-3.5 h-3.5" /> Neuer Ordner
              </button>
            )}
          </div>

          <div className="px-4 sm:px-6 pb-3 min-h-[2rem] flex items-center justify-between gap-3 flex-wrap text-xs">
            {currentSection ? (
              <div className="flex items-center gap-1 text-stone-400">
                <button
                  onClick={() => {
                    setRenameValue(currentSection.name);
                    setRenaming(true);
                  }}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 hover:text-stone-200"
                >
                  <Pencil className="w-3.5 h-3.5" /> Umbenennen
                </button>
                <button
                  onClick={() => shiftFolder(currentSection.id, -1)}
                  disabled={sections[0]?.id === currentSection.id}
                  title="Ordner nach links"
                  className="p-1 rounded hover:bg-white/5 hover:text-stone-200 disabled:opacity-30"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => shiftFolder(currentSection.id, 1)}
                  disabled={sections[sections.length - 1]?.id === currentSection.id}
                  title="Ordner nach rechts"
                  className="p-1 rounded hover:bg-white/5 hover:text-stone-200 disabled:opacity-30"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => deleteFolder(currentSection)}
                  className="flex items-center gap-1 px-2 py-1 rounded text-red-400/80 hover:bg-red-500/10 hover:text-red-300"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Ordner löschen
                </button>
              </div>
            ) : (
              <p className="text-stone-500">
                {sections.length === 0
                  ? 'Optional: Lege Ordner an (z. B. „Trauung", „Feier") und zieh Fotos einfach darauf. Ohne Ordner sehen Besucher alles zusammen.'
                  : 'Fotos auf einen Ordner ziehen zum Verschieben (markierte wandern mit) · Ordner-Reiter ziehen zum Umsortieren'}
              </p>
            )}
            {busyLine && (
              <span className={`flex items-center gap-1.5 ${uploadStatus ? 'text-stone-300' : 'text-emerald-300'}`}>
                {uploadStatus && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                {busyLine}
              </span>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {/* PC upload: drop zone + file picker, into the open folder */}
          <div
            {...gridDragProps}
            onClick={() => !uploadingMedia && fileInput.current?.click()}
            className={`rounded-xl border-2 border-dashed px-4 py-5 text-center cursor-pointer transition-colors ${
              fileOverGrid ? 'border-amber-300 bg-amber-300/10' : 'border-white/15 hover:border-white/30 hover:bg-white/[0.02]'
            }`}
          >
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={`image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime,video/webm,${AUDIO_ACCEPT}`}
              disabled={uploadingMedia}
              onChange={(e) => uploadLocalFiles(e.target.files)}
              className="hidden"
            />
            <Upload className="w-5 h-5 mx-auto text-stone-400 mb-1.5" />
            <p className="text-sm text-stone-200">
              {uploadingMedia ? uploadStatus || 'Lädt hoch …' : 'Fotos, Videos & MP3s vom PC hierher ziehen oder klicken'}
            </p>
            <p className="text-xs text-stone-500 mt-0.5">
              kommen in <span className="text-stone-300">{targetLabel}</span>
              {sections.length > 0 && ' — anderen Ordner oben wählen oder Dateien direkt auf einen Ordner-Reiter ziehen'}
            </p>
            {uploadError && <p className="text-xs text-red-400 mt-2">{uploadError}</p>}
          </div>

          {/* Other sources, collapsed by default */}
          <div className="border border-white/10 rounded-xl">
            <button
              onClick={() => setShowSources((v) => !v)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-sm text-stone-200"
            >
              <span className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-stone-400" />
                Google Drive & Link
                {driveFolders.length > 0 && (
                  <span className="text-xs text-stone-500">· {driveFolders.length} verknüpfte(r) Drive-Ordner</span>
                )}
              </span>
              <ChevronDown className={`w-4 h-4 text-stone-400 transition-transform ${showSources ? 'rotate-180' : ''}`} />
            </button>
            {showSources && (
              <div className="px-4 pb-4 space-y-4 border-t border-white/5 pt-4">
                <p className="text-xs text-stone-500">
                  Neu Hinzugefügtes kommt in <span className="text-stone-300">{targetLabel}</span>.
                </p>

                {/* Linked Drive folders — auto-resynced every ~15 min (server/lib/driveAutoSync.js), mirror additions and removals. */}
                <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 text-sm text-stone-200">
                      <FolderOpen className="w-4 h-4 text-stone-400" />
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
                      übernommen — gelöschte verschwinden ebenso automatisch wieder aus der Galerie.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {driveFolders.map((folder) => (
                        <div
                          key={folder.id}
                          className="flex items-center justify-between gap-3 bg-white/[0.02] border border-white/5 rounded-md px-3 py-2"
                        >
                          <div className="min-w-0 text-sm text-stone-200">
                            <p className="truncate">{folder.folder_name || folder.folder_id}</p>
                            <p className="text-[11px] text-stone-500">
                              {folder.last_synced_at
                                ? `Zuletzt synchronisiert: ${new Date(folder.last_synced_at).toLocaleString('de-DE')}`
                                : 'Noch nicht synchronisiert'}
                            </p>
                            {sections.length > 0 && (
                              <label className="flex items-center gap-1.5 text-[11px] text-stone-500 mt-1">
                                <Folder className="w-3 h-3" /> landet in:
                                <select
                                  value={folder.section_id ?? ''}
                                  onChange={(e) => setDriveFolderSection(folder, e.target.value)}
                                  disabled={syncingFolderId !== null}
                                  className="bg-[#1a1a1a] border border-white/10 rounded px-1.5 py-0.5 text-stone-300"
                                >
                                  <option value="">Ohne Ordner</option>
                                  {sections.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <button
                              onClick={() => syncOneFolder(folder.id)}
                              disabled={syncingFolderId !== null}
                              title="Jetzt synchronisieren"
                              className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30"
                            >
                              <RefreshCw className={`w-4 h-4 ${syncingFolderId === folder.id ? 'animate-spin' : ''}`} />
                            </button>
                            <button
                              onClick={() => removeDriveFolder(folder)}
                              disabled={syncingFolderId !== null}
                              title="Ordner abmelden (entfernt auch seine Fotos)"
                              className="w-8 h-8 rounded flex items-center justify-center text-red-400 hover:bg-red-500/10 disabled:opacity-30"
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
                      className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" /> Drive-Ordner verknüpfen
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm text-stone-200">
                      <HardDrive className="w-4 h-4 text-stone-400" /> Einzelne Dateien aus Drive
                    </div>
                    {useClassicPicker ? (
                      <>
                        <DriveFolderPicker onPick={addFromClassicPicker} label="Foto oder Video aus Drive" multiple />
                        <button
                          type="button"
                          onClick={() => setUseClassicPicker(false)}
                          className="text-xs text-stone-500 hover:text-stone-300 underline"
                        >
                          Google Picker probieren
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={pickFromDrive}
                        disabled={pickingMedia}
                        className="w-full text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white disabled:opacity-50"
                      >
                        {pickingMedia ? 'Lädt …' : 'Fotos/Videos durchsuchen …'}
                      </button>
                    )}
                    {pickerError && (
                      <p className="text-xs text-red-400">Google Picker: {pickerError} — einfache Auswahl wird stattdessen verwendet.</p>
                    )}
                  </div>

                  <form onSubmit={addPhoto} className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm text-stone-200">
                      <Link2 className="w-4 h-4 text-stone-400" /> Per Link hinzufügen
                    </div>
                    <div className="flex gap-2">
                      {(['photo', 'video', 'audio'] as const).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setMediaType(type)}
                          className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border ${
                            mediaType === type ? 'border-stone-300 text-white bg-white/10' : 'border-white/10 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {type === 'photo' ? (
                            <Image className="w-3.5 h-3.5" />
                          ) : type === 'video' ? (
                            <Video className="w-3.5 h-3.5" />
                          ) : (
                            <Music className="w-3.5 h-3.5" />
                          )}
                          {type === 'photo' ? 'Foto' : type === 'video' ? 'Video' : 'Audio'}
                        </button>
                      ))}
                    </div>
                    <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titel (optional)" className="modal-input" />
                    <input
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      placeholder={mediaType === 'video' ? 'Video-URL' : mediaType === 'audio' ? 'MP3-URL' : 'Bild-URL'}
                      required
                      className="modal-input"
                    />
                    {mediaType !== 'photo' && (
                      <input
                        value={posterUrl}
                        onChange={(e) => setPosterUrl(e.target.value)}
                        placeholder={mediaType === 'audio' ? 'Cover-Bild-URL (optional, sonst MP3-Anzeige)' : 'Vorschaubild/Poster-URL (optional)'}
                        className="modal-input"
                      />
                    )}
                    <button
                      type="submit"
                      disabled={adding}
                      className="bg-stone-100 text-stone-900 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white disabled:opacity-50"
                    >
                      {adding ? 'Fügt hinzu …' : 'Hinzufügen'}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>

          {/* Toolbar */}
          {!loading && photos.length > 0 && (
            <div className="space-y-2 text-xs text-stone-400">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} className="accent-stone-300" />
                    {selected.size > 0 ? `${selected.size} markiert` : `Alle ${visible.length} markieren`}
                  </label>
                  {selected.size > 0 && (
                    <>
                      <select
                        value=""
                        onChange={(e) => {
                          const v = e.target.value;
                          if (!v) return;
                          if (v === NEW) {
                            const name = window.prompt(`Name des neuen Ordners für ${selected.size} Datei(en):`);
                            if (name) {
                              const ids = Array.from(selected);
                              createFolder(name).then((created) => created && moveToFolder(ids, created.id, created.name));
                            }
                            return;
                          }
                          moveToFolder(Array.from(selected), v === NONE ? null : v);
                        }}
                        className="bg-[#1a1a1a] border border-white/10 rounded-md px-2 py-1.5 text-stone-200"
                        aria-label="Markierte in Ordner verschieben"
                      >
                        <option value="">In Ordner verschieben …</option>
                        {sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                        {sections.length > 0 && <option value={NONE}>Ohne Ordner</option>}
                        <option value={NEW}>+ Neuer Ordner …</option>
                      </select>
                      <button
                        onClick={deleteSelected}
                        disabled={deletingSelected}
                        className="flex items-center gap-1.5 text-red-400 hover:text-red-300 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {deletingSelected ? 'Löscht …' : 'Löschen'}
                      </button>
                      <button onClick={() => setSelected(new Set())} className="hover:text-stone-200">
                        Auswahl aufheben
                      </button>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="flex items-center gap-1.5">
                    <Stamp className="w-3.5 h-3.5" /> Wasserzeichen:
                  </span>
                  <button onClick={() => setAllWatermark(true)} className="px-2 py-1 rounded border border-white/10 hover:bg-white/5">
                    Alle
                  </button>
                  <button onClick={() => setAllWatermark(false)} className="px-2 py-1 rounded border border-white/10 hover:bg-white/5">
                    Keine
                  </button>
                  <button
                    onClick={sortByCaptureTime}
                    disabled={orderBusy}
                    title="Liest die Aufnahmezeit aus den Kameradaten (EXIF bzw. Google Drive)"
                    className="flex items-center gap-1.5 px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-50"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {orderBusy ? 'Sortiert …' : 'Nach Aufnahmezeit'}
                  </button>
                  {videosWithoutPoster.length > 0 && (
                    <button
                      onClick={generateMissingPosters}
                      disabled={posterProgress.endsWith('…')}
                      className="flex items-center gap-1.5 px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-50"
                    >
                      <Film className="w-3.5 h-3.5" /> Video-Vorschaubilder ({videosWithoutPoster.length})
                    </button>
                  )}
                </div>
              </div>
              {!watermarkConfigured && <p className="text-amber-400">Noch kein Wasserzeichen konfiguriert — Admin-Tab „Wasserzeichen".</p>}
              {(orderResult || posterProgress) && <p>{[orderResult, posterProgress].filter(Boolean).join(' ')}</p>}
              <p className="text-stone-600 hidden md:block">
                Klicken markiert (Shift+Klick: Bereich) · Ziehen sortiert um oder schiebt in einen Ordner oben
              </p>
            </div>
          )}

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
              {Array.from({ length: 10 }, (_, i) => (
                <div key={i} className="aspect-square rounded-lg bg-white/5 animate-pulse" />
              ))}
            </div>
          ) : (
            <div {...gridDragProps} className={`relative rounded-xl ${fileOverGrid ? 'ring-2 ring-amber-300/70' : ''}`}>
              {visible.length === 0 ? (
                <div className="py-14 text-center text-sm text-stone-500 border border-white/5 rounded-xl">
                  {photos.length === 0
                    ? 'Noch keine Fotos oder Videos in dieser Galerie.'
                    : currentSection
                      ? `„${currentSection.name}" ist leer — zieh Fotos aus „Alle" auf diesen Ordner-Reiter oder lade direkt hinein hoch.`
                      : 'Alle Fotos sind in Ordnern.'}
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                  {visible.map((photo, idx) => {
                    const isSel = selected.has(photo.id);
                    const isDragging = drag?.kind === 'photo' && dragIdsFor(drag.id).includes(photo.id);
                    const over = dragOverTile?.id === photo.id ? dragOverTile : null;
                    const inFolder = folderOf(photo);
                    return (
                      <div
                        key={photo.id}
                        draggable
                        onDragStart={(e) => {
                          const ids = dragIdsFor(photo.id);
                          setDrag({ kind: 'photo', id: photo.id });
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', photo.title || photo.id);
                          setCountDragImage(e, ids.length);
                        }}
                        onDragOver={(e) => {
                          if (drag?.kind !== 'photo') return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const before = e.clientX < rect.left + rect.width / 2;
                          if (over?.before !== before) setDragOverTile({ id: photo.id, before });
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                            setDragOverTile((t) => (t?.id === photo.id ? null : t));
                          }
                        }}
                        onDrop={(e) => {
                          if (drag?.kind !== 'photo') return;
                          e.preventDefault();
                          e.stopPropagation();
                          const before = dragOverTile?.id === photo.id ? dragOverTile.before : true;
                          placeBlock(dragIdsFor(drag.id), photo.id, before);
                          setDrag(null);
                          setDragOverTile(null);
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setDragOverTile(null);
                          setDragOverChip(null);
                        }}
                        className={`relative group select-none ${isDragging ? 'opacity-40' : ''}`}
                      >
                        {over && (
                          <div
                            className={`absolute top-0 bottom-6 w-1 rounded-full bg-amber-300 z-10 ${over.before ? '-left-2' : '-right-2'}`}
                          />
                        )}
                        <div
                          onClick={(e) => clickTile(e, photo)}
                          className={`relative aspect-square rounded-lg overflow-hidden bg-white/5 cursor-pointer ring-offset-2 ring-offset-[#111] ${
                            isSel ? 'ring-2 ring-stone-100' : 'hover:ring-1 hover:ring-white/30'
                          }`}
                        >
                          {photo.media_type === 'audio' ? (
                            <AudioArtwork
                              title={photo.title}
                              previewUrl={photo.preview_url}
                              mediaUrls={[photo.original_url, photo.video_url]}
                              className="w-full h-full block pointer-events-none"
                            />
                          ) : lacksPoster(photo) ? (
                            <div className="w-full h-full flex items-center justify-center">
                              <Video className="w-6 h-6 text-stone-500" />
                            </div>
                          ) : (
                            <img src={photo.preview_url} alt="" loading="lazy" draggable={false} className="w-full h-full object-cover" />
                          )}

                          {/* selection checkmark */}
                          <div
                            className={`absolute top-1.5 left-1.5 w-5 h-5 rounded-full border flex items-center justify-center ${
                              isSel ? 'bg-stone-100 border-stone-100 text-stone-900' : 'border-white/70 bg-black/30 md:opacity-0 md:group-hover:opacity-100'
                            }`}
                          >
                            {isSel && <Check className="w-3.5 h-3.5" />}
                          </div>

                          {/* badges */}
                          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
                            {photo.media_type === 'video' && (
                              <span className="bg-black/60 rounded px-1 py-0.5"><Video className="w-3 h-3 text-blue-300" /></span>
                            )}
                            {photo.media_type === 'audio' && (
                              <span className="bg-black/60 rounded px-1 py-0.5"><Music className="w-3 h-3 text-violet-300" /></span>
                            )}
                            {photo.drive_synced && (
                              <span title="Aus Google Drive" className="bg-black/60 rounded px-1 py-0.5"><HardDrive className="w-3 h-3 text-stone-300" /></span>
                            )}
                            {photo.watermark_enabled && photo.media_type === 'photo' && (
                              <span title="Wasserzeichen aktiv" className="bg-black/60 rounded px-1 py-0.5"><Stamp className="w-3 h-3 text-amber-300" /></span>
                            )}
                          </div>
                          {currentFolder === ALL && inFolder && (
                            <span className="absolute bottom-1.5 right-1.5 max-w-[60%] truncate bg-black/65 rounded px-1.5 py-0.5 text-[10px] text-stone-200">
                              {folderName(inFolder)}
                            </span>
                          )}

                          {/* hover actions (always visible on touch) */}
                          <div className="absolute top-1.5 right-1.5 flex gap-1 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                            {photo.media_type === 'audio' && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCoverFor(photo);
                                }}
                                title="Cover festlegen"
                                aria-label="Cover festlegen"
                                className="w-7 h-7 rounded-full flex items-center justify-center backdrop-blur bg-black/60 text-white hover:bg-black/80"
                              >
                                <ImagePlus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {photo.media_type === 'video' && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPosterFor(photo);
                                }}
                                title="Titelbild festlegen"
                                aria-label="Titelbild festlegen"
                                className="w-7 h-7 rounded-full flex items-center justify-center backdrop-blur bg-black/60 text-white hover:bg-black/80"
                              >
                                <ImagePlus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {photo.media_type === 'photo' && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleWatermark(photo);
                                }}
                                title="Wasserzeichen an/aus"
                                className={`w-7 h-7 rounded-full flex items-center justify-center backdrop-blur ${
                                  photo.watermark_enabled ? 'bg-amber-400/90 text-stone-900' : 'bg-black/60 text-white hover:bg-black/80'
                                }`}
                              >
                                <Stamp className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                deletePhoto(photo);
                              }}
                              title="Entfernen"
                              className="w-7 h-7 rounded-full flex items-center justify-center bg-black/60 text-red-300 hover:bg-red-600 hover:text-white backdrop-blur"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          <p className="flex-1 min-w-0 text-[11px] text-stone-400 truncate" title={photo.title}>
                            {photo.title || 'Ohne Titel'}
                          </p>
                          <button
                            onClick={() => nudge(photo, -1)}
                            disabled={idx === 0}
                            title="Nach vorne"
                            className="text-stone-500 hover:text-stone-200 disabled:opacity-20 md:opacity-0 md:group-hover:opacity-100"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => nudge(photo, 1)}
                            disabled={idx === visible.length - 1}
                            title="Nach hinten"
                            className="text-stone-500 hover:text-stone-200 disabled:opacity-20 md:opacity-0 md:group-hover:opacity-100"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {fileOverGrid && (
                <div className="pointer-events-none absolute inset-0 rounded-xl bg-amber-300/10 flex items-center justify-center">
                  <span className="bg-[#111] border border-amber-300/50 rounded-full px-4 py-2 text-sm text-amber-100">
                    Loslassen zum Hochladen in {targetLabel}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {posterFor && (
        <VideoPosterDialog
          title={posterFor.title}
          videoUrl={posterFor.video_url || posterFor.original_url}
          posterUrl={lacksPoster(posterFor) ? null : posterFor.preview_url}
          onClose={() => setPosterFor(null)}
          onSave={async (blob) => {
            const updated = await adminGalleriesApi.setVideoPoster(gallery.id, posterFor.id, blob);
            setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
          onRemove={async () => {
            const updated = await adminGalleriesApi.removePoster(gallery.id, posterFor.id);
            setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
        />
      )}

      {coverFor && (
        <AudioCoverDialog
          title={coverFor.title}
          previewUrl={coverFor.preview_url}
          mediaUrls={[coverFor.original_url, coverFor.video_url]}
          onClose={() => setCoverFor(null)}
          onSaveImage={async (blob) => {
            const updated = await adminGalleriesApi.setVideoPoster(gallery.id, coverFor.id, blob);
            setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
          onUseGenerated={async () => {
            const updated = await adminGalleriesApi.removePoster(gallery.id, coverFor.id);
            setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
        />
      )}
    </div>
  );
}
