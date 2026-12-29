import { useEffect, useState } from 'react';
import { portfolioApi, siteSettingsApi } from '@/lib/api';
import type { PortfolioFolder, PortfolioImage, PortfolioSettings, SiteSettings } from '@/lib/api';
import { Folder, Music, Video } from 'lucide-react';
import { AudioTile } from '@/components/AudioCover';
import { WatermarkOverlay } from '@/components/WatermarkOverlay';
import { ProtectedImage } from '@/components/ProtectedImage';
import { isWatermarkConfigured } from '@/lib/watermark';

const ALL = 'all';

// With a title image, a video loads nothing until it is played (the page no
// longer pulls a chunk of every video up front). Without one, the browser
// fetches just enough to show an early frame.
function videoProps(img: PortfolioImage) {
  const src = img.video_url!;
  return img.image_url && img.image_url !== src
    ? { src, poster: img.image_url, preload: 'none' as const }
    : { src: `${src}#t=0.5`, preload: 'metadata' as const };
}
const NO_FOLDER = '__none__';

export function PortfolioSection() {
  const [settings, setSettings] = useState<PortfolioSettings | null>(null);
  const [images, setImages] = useState<PortfolioImage[]>([]);
  const [folders, setFolders] = useState<PortfolioFolder[]>([]);
  const [active, setActive] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);

  useEffect(() => {
    portfolioApi.get().then(({ settings, images, folders }) => {
      setSettings(settings);
      setImages(images);
      setFolders(folders ?? []);
      setLoading(false);
    });
    siteSettingsApi.get().then(setSiteSettings).catch(() => setSiteSettings(null));
  }, []);

  const watermarkReady = isWatermarkConfigured(siteSettings);

  // Folder tabs: only folders with something in them; "Weitere" for entries
  // in no folder. No "Alle" tab -- the first folder opens by default. No tabs
  // at all with fewer than two things to choose from (then everything shows).
  const folderIds = new Set(folders.map((f) => f.id));
  const inFolder = (id: string) =>
    id === NO_FOLDER
      ? images.filter((i) => !i.folder_id || !folderIds.has(i.folder_id))
      : images.filter((i) => i.folder_id === id);
  const tabs = [
    ...folders.map((f) => ({ id: f.id, name: f.name, count: inFolder(f.id).length })),
    { id: NO_FOLDER, name: 'Weitere', count: inFolder(NO_FOLDER).length },
  ].filter((t) => t.count > 0);
  const showTabs = tabs.length >= 2;
  const current = !showTabs ? ALL : tabs.some((t) => t.id === active) ? active : tabs[0].id;
  const shown = current === ALL ? images : inFolder(current);
  // A view of nothing but videos (e.g. a "Video" folder) gets a showreel
  // layout: big 16:9 players in one/two columns instead of small tiles.
  const videoLayout = shown.length > 0 && shown.every((i) => i.media_type === 'video' && i.video_url);

  if (loading) {
    return (
      <section className="px-6 lg:px-10 py-16 max-w-7xl mx-auto">
        <div className="h-12 w-64 bg-white/5 animate-pulse rounded mb-8" />
        <div className="columns-1 md:columns-2 lg:columns-3 gap-4 space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-white/5 animate-pulse rounded-lg h-72 break-inside-avoid" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="px-6 lg:px-10 py-16 max-w-7xl mx-auto">
      <div className="mb-10">
        <h1 className="text-3xl md:text-5xl font-light tracking-tight mb-3">
          {settings?.title ?? 'Ausgewählte Arbeiten'}
        </h1>
        <p className="text-stone-400 max-w-2xl leading-relaxed">{settings?.description ?? ''}</p>
      </div>

      {showTabs && (
        <div className="flex gap-2 overflow-x-auto pb-2 mb-8 -mx-1 px-1" role="tablist" aria-label="Portfolio-Ordner">
          {tabs.map((tab) => {
            const on = current === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={on}
                onClick={() => setActive(tab.id)}
                className={`flex-shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2 rounded-full border text-sm transition-colors ${
                  on
                    ? 'bg-stone-100 text-stone-900 border-stone-100'
                    : 'border-white/15 text-stone-300 hover:border-white/30 hover:text-white'
                }`}
              >
                <Folder className="w-3.5 h-3.5" />
                {tab.name}
                <span className={on ? 'text-stone-500' : 'text-stone-500'}>{tab.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {images.length === 0 ? (
        <p className="text-stone-500 text-sm">Das Portfolio ist noch leer.</p>
      ) : videoLayout ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {shown.map((img) => (
            <figure key={img.id}>
              <div className="overflow-hidden rounded-lg bg-black aspect-video">
                <video
                  {...videoProps(img)}
                  controls
                  playsInline
                  className="w-full h-full object-contain"
                />
              </div>
              <Caption text={img.caption} />
            </figure>
          ))}
        </div>
      ) : (
        <div className="columns-1 md:columns-2 lg:columns-3 gap-6">
          {shown.map((img) => {
            const isAudio = img.media_type === 'audio';
            const watermarked =
              img.watermark_enabled && img.media_type !== 'video' && !isAudio && watermarkReady;
            return (
              <figure key={img.id} className="break-inside-avoid mb-6 group">
                <div className="overflow-hidden rounded-lg relative">
                  {isAudio ? (
                    <AudioTile
                      title={img.caption.split('\n')[0] || ''}
                      previewUrl={img.image_url}
                      audioUrl={img.video_url || img.image_url}
                    />
                  ) : img.media_type === 'video' && img.video_url ? (
                    <video
                      {...videoProps(img)}
                      controls
                      playsInline
                      className="w-full object-cover"
                    />
                  ) : (
                    <ProtectedImage
                      protect={watermarked}
                      src={img.image_url}
                      alt={img.caption || img.title}
                      loading="lazy"
                      className="w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                    />
                  )}
                  {watermarked && siteSettings && <WatermarkOverlay settings={siteSettings} />}
                  {(img.media_type === 'video' || isAudio) && (
                    <div className="absolute top-3 right-3 pointer-events-none">
                      <div className="bg-black/60 backdrop-blur-sm px-2 py-1 rounded-full">
                        {isAudio ? <Music className="w-3.5 h-3.5 text-white" /> : <Video className="w-3.5 h-3.5 text-white" />}
                      </div>
                    </div>
                  )}
                </div>
                <Caption text={img.caption} />
              </figure>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Caption under an entry -- first line as the main text, further lines smaller. */
function Caption({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const [first, ...rest] = lines;
  return (
    <figcaption className="mt-2.5 px-0.5">
      <p className="text-sm text-stone-200 leading-snug">{first}</p>
      {rest.map((line, i) => (
        <p key={i} className="text-xs text-stone-500 leading-snug mt-0.5">
          {line}
        </p>
      ))}
    </figcaption>
  );
}
