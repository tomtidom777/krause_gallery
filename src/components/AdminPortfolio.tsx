import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { PortfolioImage, PortfolioSettings } from '@/lib/supabase';
import { Plus, Trash2, ArrowUp, ArrowDown, Save, Video, Image } from 'lucide-react';
import { DriveFolderPicker } from '@/components/DriveFolderPicker';

export function AdminPortfolio() {
  const [settings, setSettings] = useState<PortfolioSettings | null>(null);
  const [images, setImages] = useState<PortfolioImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savedSettingsAt, setSavedSettingsAt] = useState(false);

  // Add form
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [url, setUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video'>('photo');

  useEffect(() => {
    Promise.all([
      supabase.from('portfolio_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('portfolio_images').select('*').order('sort_order', { ascending: true }),
    ]).then(([s, i]) => {
      setSettings((s.data as PortfolioSettings) ?? null);
      setImages((i.data as PortfolioImage[]) ?? []);
      setLoading(false);
    });
  }, []);

  const saveSettings = async () => {
    setSavingSettings(true);
    await supabase.from('portfolio_settings').upsert({
      id: 1,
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
    const maxOrder = images.length > 0 ? Math.max(...images.map((i) => i.sort_order)) : 0;
    await supabase.from('portfolio_images').insert({
      title: title || '',
      description: desc || '',
      image_url: url,
      video_url: mediaType === 'video' ? videoUrl || url : null,
      media_type: mediaType,
      sort_order: maxOrder + 1,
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
    await supabase.from('portfolio_images').delete().eq('id', img.id);
    refreshImages();
  };

  const moveImage = async (img: PortfolioImage, direction: 'up' | 'down') => {
    const idx = images.findIndex((i) => i.id === img.id);
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === images.length - 1) return;
    const swap = direction === 'up' ? images[idx - 1] : images[idx + 1];
    await supabase.from('portfolio_images').update({ sort_order: swap.sort_order }).eq('id', img.id);
    await supabase.from('portfolio_images').update({ sort_order: img.sort_order }).eq('id', swap.id);
    refreshImages();
  };

  const refreshImages = async () => {
    const { data } = await supabase.from('portfolio_images').select('*').order('sort_order', { ascending: true });
    setImages((data as PortfolioImage[]) ?? []);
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

      {/* Drive picker */}
      <DriveFolderPicker
        onPick={(previewProxy, fileName, isVideo) => {
          setUrl(previewProxy);
          if (isVideo) {
            setMediaType('video');
            setVideoUrl(previewProxy.replace('size=thumbnail', 'size=full'));
            if (!title) setTitle(fileName.replace(/\.[^/.]+$/, ''));
          } else {
            setMediaType('photo');
            setVideoUrl('');
          }
        }}
        label="Bild oder Video aus Drive"
      />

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
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase mb-4">Portfolio-Einträge</h2>
        {images.length === 0 ? (
          <p className="text-stone-500 text-sm">Keine Portfolio-Einträge vorhanden.</p>
        ) : (
          <div className="space-y-2">
            {images.map((img, idx) => (
              <div key={img.id} className="flex items-center gap-3 bg-white/[0.02] border border-white/5 rounded-lg p-3">
                <img src={img.image_url} alt="" className="w-16 h-16 rounded object-cover flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    {img.media_type === 'video' && <Video className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />}
                    <p className="text-sm text-stone-200 truncate">{img.title || 'Ohne Titel'}</p>
                  </div>
                  <p className="text-xs text-stone-500 truncate">{img.description}</p>
                </div>
                <div className="flex items-center gap-1">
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
