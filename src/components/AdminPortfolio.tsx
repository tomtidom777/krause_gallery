import { useEffect, useState } from 'react';
import { portfolioApi, adminPortfolioApi, driveApi, uploadsApi } from '@/lib/api';
import type { PortfolioImage, PortfolioSettings } from '@/lib/api';
import { Plus, Trash2, ArrowUp, ArrowDown, Save, Video, Image, HardDrive, Upload, Stamp } from 'lucide-react';
import { openMediaPicker } from '@/lib/googleDrivePicker';
import { DriveFolderPicker } from '@/components/DriveFolderPicker';

export function AdminPortfolio() {
  const [settings, setSettings] = useState<PortfolioSettings | null>(null);
  const [images, setImages] = useState<PortfolioImage[]>([]);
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
  const [mediaType, setMediaType] = useState<'photo' | 'video'>('photo');
  const [pickingMedia, setPickingMedia] = useState(false);
  const [pickerError, setPickerError] = useState('');
  // The classic dropdown-based picker is the default (only needs the OAuth
  // connection, no separate API key) — the native Google Picker is opt-in.
  const [useClassicPicker, setUseClassicPicker] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState('');

  useEffect(() => {
    portfolioApi.get().then(({ settings, images }) => {
      setSettings(settings);
      setImages(images);
      setLoading(false);
    });
  }, []);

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
      image_url: url,
      video_url: mediaType === 'video' ? videoUrl || url : null,
      media_type: mediaType,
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
    setSelected((prev) => (prev.size === images.length ? new Set() : new Set(images.map((i) => i.id))));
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

  const moveImage = async (img: PortfolioImage, direction: 'up' | 'down') => {
    const idx = images.findIndex((i) => i.id === img.id);
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === images.length - 1) return;
    const swap = direction === 'up' ? images[idx - 1] : images[idx + 1];
    await adminPortfolioApi.updateImage(img.id, { sort_order: swap.sort_order });
    await adminPortfolioApi.updateImage(swap.id, { sort_order: img.sort_order });
    refreshImages();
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
    });
    refreshImages();
  };

  const uploadLocalFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    setUploadError('');
    try {
      for (const file of Array.from(files)) {
        const { url } = await uploadsApi.upload(file);
        await adminPortfolioApi.addImage({
          title: file.name.replace(/\.[^/.]+$/, ''),
          description: '',
          image_url: url,
          media_type: 'photo',
        });
      }
      refreshImages();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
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
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={uploadingMedia}
            onChange={(e) => uploadLocalFiles(e.target.files)}
            className="block w-full text-xs text-stone-400 file:mr-2 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-stone-100 file:text-stone-900 hover:file:bg-white file:cursor-pointer cursor-pointer"
          />
          {uploadingMedia && <p className="text-xs text-stone-400">Lädt hoch …</p>}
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
        </div>
        <form onSubmit={addImage} className="space-y-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titel (optional)" className="modal-input" />
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Beschreibung (optional)" className="modal-input" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={mediaType === 'video' ? 'Vorschaubild URL' : 'Bild URL'} required className="modal-input" />
          {mediaType === 'video' && (
            <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="Video URL (leer = wie Vorschaubild)" className="modal-input" />
          )}
          <button type="submit" className="flex items-center gap-2 bg-stone-100 text-stone-900 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white transition-colors">
            <Plus className="w-4 h-4" /> Hinzufügen
          </button>
        </form>
      </div>

      {/* Image list */}
      <div>
        <div className="flex items-center justify-between mb-4">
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
        {images.length === 0 ? (
          <p className="text-stone-500 text-sm">Keine Portfolio-Einträge vorhanden.</p>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-stone-400">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected.size === images.length}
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
            {images.map((img, idx) => (
              <div key={img.id} className="flex items-center gap-3 bg-white/[0.02] border border-white/5 rounded-lg p-3">
                <input
                  type="checkbox"
                  checked={selected.has(img.id)}
                  onChange={() => toggleSelected(img.id)}
                  className="accent-stone-300 flex-shrink-0"
                />
                <img src={img.image_url} alt="" className="w-16 h-16 rounded object-cover flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    {img.media_type === 'video' && <Video className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />}
                    <p className="text-sm text-stone-200 truncate">{img.title || 'Ohne Titel'}</p>
                  </div>
                  <p className="text-xs text-stone-500 truncate">{img.description}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => toggleWatermark(img)}
                    title="Wasserzeichen für dieses Bild"
                    className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
                      img.watermark_enabled ? 'text-amber-400 bg-amber-400/10' : 'text-stone-500 hover:bg-white/5'
                    }`}
                  >
                    <Stamp className="w-4 h-4" />
                  </button>
                  <button onClick={() => moveImage(img, 'up')} disabled={idx === 0} className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button onClick={() => moveImage(img, 'down')} disabled={idx === images.length - 1} className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button onClick={() => deleteImage(img)} className="w-8 h-8 rounded flex items-center justify-center text-red-400 hover:bg-red-500/10 transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
