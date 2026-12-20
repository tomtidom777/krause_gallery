import { useEffect, useState } from 'react';
import { portfolioApi, adminPortfolioApi, driveApi } from '@/lib/api';
import type { PortfolioFolder, PortfolioImage, PortfolioSettings } from '@/lib/api';
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Save,
  Video,
  Image,
  HardDrive,
  Upload,
  Stamp,
  Folder,
  FolderPlus,
  GripVertical,
  Pencil,
  Check,
  Music,
  ImagePlus,
} from 'lucide-react';
import { AudioArtwork } from '@/components/AudioCover';
import { AudioCoverDialog } from '@/components/AudioCoverDialog';
import { VideoPosterDialog } from '@/components/VideoPosterDialog';
import { AUDIO_ACCEPT, VIDEO_ACCEPT, isVideoFile } from '@/lib/media';
import { captureVideoFrame } from '@/lib/videoPoster';
import { openMediaPicker } from '@/lib/googleDrivePicker';
import { DriveFolderPicker } from '@/components/DriveFolderPicker';

const ALL = 'all';
const NO_FOLDER = '__none__';
const NEW_FOLDER = '__new__';
const ENTRY_MIME = 'application/x-portfolio-entries';
const FOLDER_MIME = 'application/x-portfolio-folder';

export function AdminPortfolio() {
  const [settings, setSettings] = useState<PortfolioSettings | null>(null);
  const [images, setImages] = useState<PortfolioImage[]>([]);
  // Audio entry whose cover dialog is open.
  const [coverFor, setCoverFor] = useState<PortfolioImage | null>(null);
  const [posterFor, setPosterFor] = useState<PortfolioImage | null>(null);
  const [folders, setFolders] = useState<PortfolioFolder[]>([]);
  // 'all' | a folder id | NO_FOLDER -- which part of the list is shown, and
  // where newly added entries land.
  const [activeFolder, setActiveFolder] = useState<string>(ALL);
  const [dropChip, setDropChip] = useState<string | null>(null);
  const [dropRow, setDropRow] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savedSettingsAt, setSavedSettingsAt] = useState(false);

  // Add form
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [url, setUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video' | 'audio'>('photo');
  const [pickingMedia, setPickingMedia] = useState(false);
  const [pickerError, setPickerError] = useState('');
  // The classic dropdown-based picker is the default (only needs the OAuth
  // connection, no separate API key) — the native Google Picker is opt-in.
  const [useClassicPicker, setUseClassicPicker] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState('');

  useEffect(() => {
    portfolioApi.get().then(({ settings, images, folders }) => {
      setSettings(settings);
      setImages(images);
      setFolders(folders ?? []);
      setLoading(false);
    });
  }, []);

  const folderIds = new Set(folders.map((f) => f.id));
  const inFolder = (img: PortfolioImage, id: string) =>
    id === ALL ||
    (id === NO_FOLDER ? !img.folder_id || !folderIds.has(img.folder_id) : img.folder_id === id);
  const countIn = (id: string) => images.filter((i) => inFolder(i, id)).length;
  const activeIsFolder = folderIds.has(activeFolder);
  const visible = images.filter((i) => inFolder(i, activeFolder));
  // New entries go into the open folder ("Alle"/"Ohne Ordner" = no folder).
  const targetFolderId = activeIsFolder ? activeFolder : null;
  const targetLabel = activeIsFolder
    ? `den Ordner „${folders.find((f) => f.id === activeFolder)?.name}“`
    : 'keinen Ordner';

  const flash = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((n) => (n === text ? '' : n)), 3000);
  };

  const refreshAll = async () => {
    const data = await portfolioApi.get();
    setImages(data.images);
    setFolders(data.folders ?? []);
  };

  const moveEntries = async (ids: string[], folderId: string | null) => {
    if (ids.length === 0) return;
    setImages((prev) => prev.map((i) => (ids.includes(i.id) ? { ...i, folder_id: folderId } : i)));
    setSelected(new Set());
    const name = folderId ? folders.find((f) => f.id === folderId)?.name : null;
    flash(`${ids.length} Eintrag/Einträge → ${name ? `„${name}“` : 'Ohne Ordner'}`);
    const { images } = await adminPortfolioApi.moveToFolder(ids, folderId);
    setImages(images);
  };

  const createFolder = async (moveIds?: string[]) => {
    const name = window.prompt('Name des neuen Ordners (z. B. „Video“ oder „Konzerte“):')?.trim();
    if (!name) return;
    const folder = await adminPortfolioApi.createFolder(name);
    setFolders((prev) => [...prev, folder]);
    if (moveIds && moveIds.length > 0) await moveEntries(moveIds, folder.id);
    else setActiveFolder(folder.id);
  };

  const renameFolder = async (id: string) => {
    const folder = folders.find((f) => f.id === id);
    if (!folder) return;
    const name = window.prompt('Ordner umbenennen:', folder.name)?.trim();
    if (!name || name === folder.name) return;
    const saved = await adminPortfolioApi.renameFolder(id, name);
    setFolders((prev) => prev.map((f) => (f.id === id ? saved : f)));
  };

  const deleteFolder = async (id: string) => {
    const folder = folders.find((f) => f.id === id);
    if (!folder) return;
    if (!confirm(`Ordner „${folder.name}“ löschen? Die Bilder darin bleiben erhalten und landen in „Ohne Ordner“.`)) return;
    await adminPortfolioApi.removeFolder(id);
    setActiveFolder(ALL);
    refreshAll();
  };

  const saveFolderOrder = async (ordered: PortfolioFolder[]) => {
    setFolders(ordered);
    setFolders(await adminPortfolioApi.reorderFolders(ordered.map((f) => f.id)));
  };
  const shiftFolder = (id: string, dir: -1 | 1) => {
    const idx = folders.findIndex((f) => f.id === id);
    const to = idx + dir;
    if (idx < 0 || to < 0 || to >= folders.length) return;
    const next = [...folders];
    [next[idx], next[to]] = [next[to], next[idx]];
    saveFolderOrder(next);
  };
  const moveFolderBefore = (id: string, beforeId: string) => {
    const moving = folders.find((f) => f.id === id);
    if (!moving) return;
    const rest = folders.filter((f) => f.id !== id);
    const at = rest.findIndex((f) => f.id === beforeId);
    rest.splice(at < 0 ? rest.length : at, 0, moving);
    saveFolderOrder(rest);
  };

  // Order is global; moving within a filtered view puts the entries right
  // before the target entry in the full list.
  const saveOrder = async (ordered: PortfolioImage[]) => {
    setImages(ordered);
    const { images } = await adminPortfolioApi.reorderImages(ordered.map((i) => i.id));
    setImages(images);
  };
  const reorderBefore = (ids: string[], beforeId: string) => {
    if (ids.includes(beforeId)) return;
    const moving = images.filter((i) => ids.includes(i.id));
    const rest = images.filter((i) => !ids.includes(i.id));
    const at = rest.findIndex((i) => i.id === beforeId);
    rest.splice(at < 0 ? rest.length : at, 0, ...moving);
    saveOrder(rest);
  };
  const nudge = (img: PortfolioImage, dir: -1 | 1) => {
    const idx = visible.findIndex((i) => i.id === img.id);
    const neighbour = visible[idx + dir];
    if (!neighbour) return;
    const next = [...images];
    const a = next.findIndex((i) => i.id === img.id);
    const b = next.findIndex((i) => i.id === neighbour.id);
    [next[a], next[b]] = [next[b], next[a]];
    saveOrder(next);
  };

  const saveCaption = async (img: PortfolioImage, caption: string) => {
    setImages((prev) => prev.map((i) => (i.id === img.id ? { ...i, caption } : i)));
    await adminPortfolioApi.updateImage(img.id, { caption });
  };

  const saveSettings = async () => {
    setSavingSettings(true);
    await adminPortfolioApi.saveSettings({
      title: settings?.title ?? '',
      description: settings?.description ?? '',
    });
    setSavingSettings(false);
    setSavedSettingsAt(true);
    setTimeout(() => setSavedSettingsAt(false), 2000);
  };

  const addImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;
    await adminPortfolioApi.addImage({
      title: title || '',
      description: desc || '',
      // Audio: `url` is the MP3, the second field an optional cover image.
      image_url: mediaType === 'audio' ? videoUrl || url : url,
      video_url: mediaType === 'video' ? videoUrl || url : mediaType === 'audio' ? url : null,
      media_type: mediaType,
      caption: desc || '',
      folder_id: targetFolderId,
    });
    setTitle('');
    setDesc('');
    setUrl('');
    setVideoUrl('');
    setMediaType('photo');
    refreshImages();
  };

  const deleteImage = async (img: PortfolioImage) => {
    if (!confirm('Eintrag aus dem Portfolio entfernen?')) return;
    await adminPortfolioApi.removeImage(img.id);
    setSelected((prev) => {
      if (!prev.has(img.id)) return prev;
      const next = new Set(prev);
      next.delete(img.id);
      return next;
    });
    refreshImages();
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
    setSelected(visible.every((i) => selected.has(i.id)) ? new Set() : new Set(visible.map((i) => i.id)));
  };

  const deleteSelected = async () => {
    if (selected.size === 0 || deletingSelected) return;
    if (!confirm(`${selected.size} Eintrag/Einträge wirklich entfernen?`)) return;
    setDeletingSelected(true);
    try {
      await adminPortfolioApi.removeImages(Array.from(selected));
      setSelected(new Set());
      refreshImages();
    } finally {
      setDeletingSelected(false);
    }
  };

  const refreshImages = async () => {
    const { images } = await portfolioApi.get();
    setImages(images);
  };

  const toggleWatermark = async (img: PortfolioImage) => {
    await adminPortfolioApi.updateImage(img.id, { watermark_enabled: !img.watermark_enabled });
    refreshImages();
  };

  const setAllWatermark = async (enabled: boolean) => {
    await adminPortfolioApi.setAllWatermark(enabled);
    refreshImages();
  };

  const pickFromDrive = async () => {
    setPickingMedia(true);
    setPickerError('');
    try {
      const picked = await openMediaPicker({ multiple: true });
      for (const file of picked) {
        const isVideo = file.mimeType?.includes('video/') ?? false;
        const imageUrl = driveApi.imageUrl(file.id, 'thumbnail');
        await adminPortfolioApi.addImage({
          title: file.name.replace(/\.[^/.]+$/, ''),
          description: '',
          image_url: imageUrl,
          video_url: isVideo ? driveApi.imageUrl(file.id, 'full') : null,
          media_type: isVideo ? 'video' : 'photo',
          folder_id: targetFolderId,
        });
      }
      if (picked.length > 0) refreshImages();
    } catch (err) {
      setPickerError(err instanceof Error ? err.message : 'Auswahl fehlgeschlagen.');
      setUseClassicPicker(true);
    }
    setPickingMedia(false);
  };

  const addFromClassicPicker = async (previewProxy: string, fileName: string, isVideo: boolean) => {
    await adminPortfolioApi.addImage({
      title: fileName.replace(/\.[^/.]+$/, ''),
      description: '',
      image_url: previewProxy,
      video_url: isVideo ? previewProxy.replace('size=thumbnail', 'size=full') : null,
      media_type: isVideo ? 'video' : 'photo',
      folder_id: targetFolderId,
    });
    refreshImages();
  };

  const uploadLocalFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    setUploadingMedia(true);
    setUploadError('');
    try {
      for (const [i, file] of list.entries()) {
        const label = `${list.length > 1 ? `${i + 1}/${list.length}: ` : ''}${file.name}`;
        const video = isVideoFile(file);
        // Grab a still frame in the browser first (no ffmpeg on the server);
        // it becomes the video's title image -- changeable via "Titelbild".
        let poster: Blob | null = null;
        if (video) {
          setUploadStatus(`${label} – Vorschaubild …`);
          poster = await captureVideoFrame(file);
        }
        const { url, media_type } = await adminPortfolioApi.upload(file, (f) =>
          setUploadStatus(`${label} – ${Math.round(f * 100)} %`),
        );
        let imageUrl = url;
        if (media_type === 'video' && poster) {
          setUploadStatus(`${label} – speichert …`);
          imageUrl = (await adminPortfolioApi.upload(new File([poster], 'titelbild.jpg', { type: 'image/jpeg' }))).url;
        }
        await adminPortfolioApi.addImage({
          title: file.name.replace(/\.[^/.]+$/, ''),
          description: '',
          // Audio starts without its own cover (image_url = the file itself
          // -> generated "MP3 display" cover); a video without a grabbed
          // frame likewise (-> an early frame of the video is shown).
          image_url: imageUrl,
          video_url: media_type ? url : null,
          media_type: media_type ?? 'photo',
          folder_id: targetFolderId,
        });
        refreshImages();
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
    setUploadStatus('');
    setUploadingMedia(false);
  };

  if (loading) return <p className="text-stone-500 text-sm">Lade …</p>;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-light tracking-tight mb-6">Portfolio verwalten</h1>

        {/* Settings */}
        <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Portfolio-Titel & Beschreibung</h2>
          <div>
            <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Titel</label>
            <input
              value={settings?.title ?? ''}
              onChange={(e) => setSettings((s) => ({ id: 1, title: e.target.value, description: s?.description ?? '' }))}
              className="modal-input"
            />
          </div>
          <div>
            <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Beschreibung</label>
            <textarea
              value={settings?.description ?? ''}
              onChange={(e) => setSettings((s) => ({ id: 1, title: s?.title ?? '', description: e.target.value }))}
              rows={2}
              className="modal-input resize-none"
            />
          </div>
          <button
            onClick={saveSettings}
            disabled={savingSettings}
            className="flex items-center gap-2 bg-stone-100 text-stone-900 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white transition-colors disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {savingSettings ? 'Speichert …' : savedSettingsAt ? 'Gespeichert' : 'Speichern'}
          </button>
        </div>
      </div>

      {/* Two parallel media sources: Drive picker and local PC upload */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm text-stone-200">
            <HardDrive className="w-4 h-4 text-stone-400" />
            <span>Aus Google Drive</span>
          </div>
          {useClassicPicker ? (
            <>
              <DriveFolderPicker onPick={addFromClassicPicker} label="Bild oder Video aus Drive" multiple />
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
              {pickingMedia ? 'Lädt …' : 'Bilder/Videos durchsuchen …'}
            </button>
          )}
          {pickerError && (
            <p className="text-xs text-red-400">
              Google Picker: {pickerError} — einfache Auswahl wird stattdessen verwendet.
            </p>
          )}
        </div>

        <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm text-stone-200">
            <Upload className="w-4 h-4 text-stone-400" />
            <span>Vom PC hochladen</span>
          </div>
          <input
            type="file"
            multiple
            accept={`image/png,image/jpeg,image/webp,image/gif,${VIDEO_ACCEPT},${AUDIO_ACCEPT}`}
            disabled={uploadingMedia}
            onChange={(e) => uploadLocalFiles(e.target.files)}
            className="block w-full text-xs text-stone-400 file:mr-2 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-stone-100 file:text-stone-900 hover:file:bg-white file:cursor-pointer cursor-pointer"
          />
          <p className="text-[11px] text-stone-500">Fotos, Videos (MP4, MOV, WebM) und MP3s – ohne Größenlimit.</p>
          {uploadingMedia && <p className="text-xs text-stone-400 truncate">{uploadStatus || 'Lädt hoch …'}</p>}
          {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}
        </div>
      </div>

      {/* Add image */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Hinzufügen</h2>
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
          <button
            type="button"
            onClick={() => setMediaType('audio')}
            className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border transition-colors ${
              mediaType === 'audio' ? 'border-stone-300 text-white bg-white/10' : 'border-white/10 text-stone-400 hover:text-stone-200'
            }`}
          >
            <Music className="w-3.5 h-3.5" /> Audio
          </button>
        </div>
        <form onSubmit={addImage} className="space-y-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Interner Name (optional, wird nicht angezeigt)" className="modal-input" />
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Bildunterschrift (optional, z. B. wer/wo)" className="modal-input" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={mediaType === 'video' ? 'Vorschaubild URL' : mediaType === 'audio' ? 'MP3 URL' : 'Bild URL'} required className="modal-input" />
          {mediaType === 'video' && (
            <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="Video URL (leer = wie Vorschaubild)" className="modal-input" />
          )}
          {mediaType === 'audio' && (
            <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="Cover-Bild URL (optional, sonst MP3-Anzeige)" className="modal-input" />
          )}
          <button type="submit" className="flex items-center gap-2 bg-stone-100 text-stone-900 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white transition-colors">
            <Plus className="w-4 h-4" /> Hinzufügen
          </button>
        </form>
      </div>

      {/* Image list */}
      <div>
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Portfolio-Einträge</h2>
          {images.length > 0 && (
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
          )}
        </div>

        {/* Folder bar: click to open, drop entries on a chip to move them,
            drag a folder chip onto another to reorder folders. */}
        <div className="sticky top-20 z-30 -mx-1 px-1 py-2 bg-[#0a0a0a]/95 backdrop-blur-sm">
          <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Portfolio-Ordner">
            {[
              { id: ALL, name: 'Alle', count: images.length, folder: false },
              ...folders.map((f) => ({ id: f.id, name: f.name, count: countIn(f.id), folder: true })),
              { id: NO_FOLDER, name: 'Ohne Ordner', count: countIn(NO_FOLDER), folder: false },
            ].map((chip) => {
              const on = activeFolder === chip.id;
              const over = dropChip === chip.id;
              return (
                <button
                  key={chip.id}
                  role="tab"
                  aria-selected={on}
                  data-chip={chip.name}
                  draggable={chip.folder}
                  onDragStart={(e) => {
                    if (!chip.folder) return;
                    e.dataTransfer.setData(FOLDER_MIME, chip.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    const types = Array.from(e.dataTransfer.types);
                    const okEntries = types.includes(ENTRY_MIME) && chip.id !== ALL;
                    const okFolder = types.includes(FOLDER_MIME) && chip.folder;
                    if (!okEntries && !okFolder) return;
                    e.preventDefault();
                    setDropChip(chip.id);
                  }}
                  onDragLeave={() => setDropChip((c) => (c === chip.id ? null : c))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropChip(null);
                    const folderId = e.dataTransfer.getData(FOLDER_MIME);
                    if (folderId) {
                      if (chip.folder && folderId !== chip.id) moveFolderBefore(folderId, chip.id);
                      return;
                    }
                    const ids = e.dataTransfer.getData(ENTRY_MIME);
                    if (ids && chip.id !== ALL) moveEntries(ids.split(','), chip.id === NO_FOLDER ? null : chip.id);
                  }}
                  onClick={() => {
                    setActiveFolder(chip.id);
                    setSelected(new Set());
                  }}
                  onDoubleClick={() => chip.folder && renameFolder(chip.id)}
                  className={`flex-shrink-0 whitespace-nowrap flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-sm transition-colors ${
                    over
                      ? 'border-amber-400 bg-amber-400/15 text-white'
                      : on
                        ? 'bg-stone-100 text-stone-900 border-stone-100'
                        : 'border-white/15 text-stone-300 hover:border-white/30 hover:text-white'
                  }`}
                >
                  {chip.folder && <Folder className="w-3.5 h-3.5" />}
                  {chip.name}
                  <span className="text-stone-500">{chip.count}</span>
                </button>
              );
            })}
            <button
              onClick={() => createFolder()}
              onDragOver={(e) => {
                if (!Array.from(e.dataTransfer.types).includes(ENTRY_MIME)) return;
                e.preventDefault();
                setDropChip(NEW_FOLDER);
              }}
              onDragLeave={() => setDropChip((c) => (c === NEW_FOLDER ? null : c))}
              onDrop={(e) => {
                e.preventDefault();
                setDropChip(null);
                const ids = e.dataTransfer.getData(ENTRY_MIME);
                if (ids) createFolder(ids.split(','));
              }}
              className={`flex-shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-dashed text-sm transition-colors ${
                dropChip === NEW_FOLDER
                  ? 'border-amber-400 bg-amber-400/15 text-white'
                  : 'border-white/20 text-stone-400 hover:text-white hover:border-white/40'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5" /> Neuer Ordner
            </button>
          </div>
          {activeIsFolder && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-stone-400">
              <button onClick={() => renameFolder(activeFolder)} className="flex items-center gap-1 hover:text-white">
                <Pencil className="w-3.5 h-3.5" /> Umbenennen
              </button>
              <button onClick={() => shiftFolder(activeFolder, -1)} className="flex items-center gap-1 hover:text-white">
                <ArrowLeft className="w-3.5 h-3.5" /> nach links
              </button>
              <button onClick={() => shiftFolder(activeFolder, 1)} className="flex items-center gap-1 hover:text-white">
                <ArrowRight className="w-3.5 h-3.5" /> nach rechts
              </button>
              <button onClick={() => deleteFolder(activeFolder)} className="flex items-center gap-1 text-red-400 hover:text-red-300">
                <Trash2 className="w-3.5 h-3.5" /> Ordner löschen
              </button>
            </div>
          )}
          <p className="text-xs text-stone-500 mt-2">
            Neue Einträge landen in {targetLabel}. Einträge an der{' '}
            <GripVertical className="inline w-3 h-3 -mt-0.5" /> ziehen: auf einen Ordner zum Verschieben, auf einen
            anderen Eintrag zum Umsortieren.
          </p>
          {notice && <p className="text-xs text-amber-400 mt-1">{notice}</p>}
        </div>

        {visible.length === 0 ? (
          <p className="text-stone-500 text-sm mt-4">
            {images.length === 0 ? 'Keine Portfolio-Einträge vorhanden.' : 'In diesem Ordner ist noch nichts.'}
          </p>
        ) : (
          <div className="space-y-2 mt-3">
            <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-stone-400">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visible.length > 0 && visible.every((i) => selected.has(i.id))}
                  onChange={toggleSelectAll}
                  className="accent-stone-300"
                />
                {selected.size > 0 ? `${selected.size} ausgewählt` : 'Alle auswählen'}
              </label>
              {selected.size > 0 && (
                <div className="flex items-center gap-3">
                  <select
                    value=""
                    aria-label="In Ordner verschieben"
                    onChange={(e) => {
                      const v = e.target.value;
                      e.target.value = '';
                      if (!v) return;
                      if (v === NEW_FOLDER) createFolder(Array.from(selected));
                      else moveEntries(Array.from(selected), v === NO_FOLDER ? null : v);
                    }}
                    className="bg-transparent border border-white/15 rounded px-2 py-1 text-stone-300"
                  >
                    <option value="">In Ordner verschieben …</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id} className="bg-stone-900">
                        {f.name}
                      </option>
                    ))}
                    <option value={NO_FOLDER} className="bg-stone-900">Ohne Ordner</option>
                    <option value={NEW_FOLDER} className="bg-stone-900">+ Neuer Ordner …</option>
                  </select>
                  <button
                    onClick={deleteSelected}
                    disabled={deletingSelected}
                    className="flex items-center gap-1.5 text-red-400 hover:text-red-300 disabled:opacity-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {deletingSelected ? 'Löscht …' : `Löschen (${selected.size})`}
                  </button>
                </div>
              )}
            </div>
            {visible.map((img, idx) => {
              const folderName = img.folder_id ? folders.find((f) => f.id === img.folder_id)?.name : null;
              return (
                <div
                  key={img.id}
                  data-entry={img.title}
                  onDragOver={(e) => {
                    if (!Array.from(e.dataTransfer.types).includes(ENTRY_MIME)) return;
                    e.preventDefault();
                    setDropRow(img.id);
                  }}
                  onDragLeave={() => setDropRow((r) => (r === img.id ? null : r))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropRow(null);
                    const ids = e.dataTransfer.getData(ENTRY_MIME);
                    if (ids) reorderBefore(ids.split(','), img.id);
                  }}
                  className={`flex items-start gap-3 bg-white/[0.02] border rounded-lg p-3 transition-colors ${
                    dropRow === img.id ? 'border-amber-400/70 border-t-2' : 'border-white/5'
                  } ${selected.has(img.id) ? 'bg-white/[0.06]' : ''}`}
                >
                  <div
                    draggable
                    onDragStart={(e) => {
                      const ids = selected.has(img.id) ? visible.filter((i) => selected.has(i.id)).map((i) => i.id) : [img.id];
                      e.dataTransfer.setData(ENTRY_MIME, ids.join(','));
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDropChip(null);
                      setDropRow(null);
                    }}
                    title="Ziehen zum Verschieben"
                    className="self-center cursor-grab active:cursor-grabbing text-stone-600 hover:text-stone-300 -ml-1"
                  >
                    <GripVertical className="w-4 h-4" />
                  </div>
                  <input
                    type="checkbox"
                    checked={selected.has(img.id)}
                    onChange={() => toggleSelected(img.id)}
                    className="accent-stone-300 flex-shrink-0 self-center"
                  />
                  {img.media_type === 'audio' ? (
                    <AudioArtwork
                      title={img.caption.split('\n')[0] || ''}
                      previewUrl={img.image_url}
                      mediaUrls={[img.video_url]}
                      className="w-20 h-20 rounded flex-shrink-0"
                    />
                  ) : img.media_type === 'video' && img.video_url && img.image_url === img.video_url ? (
                    <video
                      src={`${img.video_url}#t=0.5`}
                      muted
                      playsInline
                      preload="metadata"
                      className="w-20 h-20 rounded object-cover flex-shrink-0 bg-black pointer-events-none"
                    />
                  ) : (
                    <img src={img.image_url} alt="" className="w-20 h-20 rounded object-cover flex-shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-1.5">
                      {img.media_type === 'video' && <Video className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />}
                      {img.media_type === 'audio' && <Music className="w-3.5 h-3.5 text-violet-400 flex-shrink-0" />}
                      <p className="text-xs text-stone-500 truncate">{img.title || 'Ohne Titel'}</p>
                      {activeFolder === ALL && folderName && (
                        <span className="flex-shrink-0 flex items-center gap-1 text-[10px] text-stone-400 border border-white/10 rounded-full px-1.5 py-0.5">
                          <Folder className="w-2.5 h-2.5" /> {folderName}
                        </span>
                      )}
                    </div>
                    <CaptionField image={img} onSave={(caption) => saveCaption(img, caption)} />
                  </div>
                  <div className="flex flex-col sm:flex-row items-center gap-1 self-center">
                    {img.media_type === 'video' && img.video_url && (
                      <button
                        onClick={() => setPosterFor(img)}
                        title="Titelbild festlegen"
                        aria-label="Titelbild festlegen"
                        className="w-8 h-8 rounded flex items-center justify-center text-stone-300 hover:bg-white/5 transition-colors"
                      >
                        <ImagePlus className="w-4 h-4" />
                      </button>
                    )}
                    {img.media_type === 'audio' && (
                      <button
                        onClick={() => setCoverFor(img)}
                        title="Cover festlegen"
                        aria-label="Cover festlegen"
                        className="w-8 h-8 rounded flex items-center justify-center text-stone-300 hover:bg-white/5 transition-colors"
                      >
                        <ImagePlus className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => toggleWatermark(img)}
                      title="Wasserzeichen für dieses Bild"
                      className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
                        img.watermark_enabled ? 'text-amber-400 bg-amber-400/10' : 'text-stone-500 hover:bg-white/5'
                      }`}
                    >
                      <Stamp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => nudge(img, -1)}
                      disabled={idx === 0}
                      title="Nach oben"
                      className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => nudge(img, 1)}
                      disabled={idx === visible.length - 1}
                      title="Nach unten"
                      className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => deleteImage(img)}
                      title="Entfernen"
                      className="w-8 h-8 rounded flex items-center justify-center text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {posterFor?.video_url && (
        <VideoPosterDialog
          title={posterFor.caption.split('\n')[0] || posterFor.title}
          videoUrl={posterFor.video_url}
          posterUrl={posterFor.image_url && posterFor.image_url !== posterFor.video_url ? posterFor.image_url : null}
          onClose={() => setPosterFor(null)}
          onSave={async (blob) => {
            const { url } = await adminPortfolioApi.upload(new File([blob], 'titelbild.jpg', { type: 'image/jpeg' }));
            const updated = await adminPortfolioApi.updateImage(posterFor.id, { image_url: url });
            setImages((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
          }}
          onRemove={async () => {
            const updated = await adminPortfolioApi.updateImage(posterFor.id, { image_url: posterFor.video_url ?? '' });
            setImages((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
          }}
        />
      )}

      {coverFor && (
        <AudioCoverDialog
          title={coverFor.caption.split('\n')[0] || coverFor.title}
          previewUrl={coverFor.image_url}
          mediaUrls={[coverFor.video_url]}
          onClose={() => setCoverFor(null)}
          onSaveImage={async (blob) => {
            const { url } = await adminPortfolioApi.upload(new File([blob], 'cover.jpg', { type: 'image/jpeg' }));
            const updated = await adminPortfolioApi.updateImage(coverFor.id, { image_url: url });
            setImages((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
          }}
          onUseGenerated={async () => {
            const updated = await adminPortfolioApi.updateImage(coverFor.id, { image_url: coverFor.video_url ?? '' });
            setImages((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
          }}
        />
      )}
    </div>
  );
}

/**
 * Caption shown under the entry on the public portfolio. Saved when the
 * field loses focus (or Ctrl/Cmd+Enter); Enter alone adds a second line.
 */
function CaptionField({ image, onSave }: { image: PortfolioImage; onSave: (caption: string) => Promise<void> }) {
  const [value, setValue] = useState(image.caption);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  useEffect(() => setValue(image.caption), [image.caption]);
  const save = async () => {
    const next = value.replace(/\s+$/, '');
    if (next === image.caption) return;
    setState('saving');
    await onSave(next);
    setState('saved');
    window.setTimeout(() => setState('idle'), 1500);
  };
  return (
    <div className="relative">
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.target as HTMLTextAreaElement).blur();
        }}
        rows={2}
        placeholder="Bildunterschrift – wer ist das, wo ist das? (2. Zeile wird kleiner angezeigt)"
        aria-label="Bildunterschrift"
        className="w-full bg-white/[0.03] border border-white/10 rounded-md px-2.5 py-1.5 text-sm text-stone-200 placeholder:text-stone-600 focus:border-white/30 focus:outline-none resize-y"
      />
      {state !== 'idle' && (
        <span className="absolute right-2 bottom-2 text-[10px] text-stone-400 flex items-center gap-1 pointer-events-none">
          {state === 'saving' ? 'speichert …' : (
            <>
              <Check className="w-3 h-3 text-green-400" /> gespeichert
            </>
          )}
        </span>
      )}
    </div>
  );
}
