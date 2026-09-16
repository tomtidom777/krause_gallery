import { useEffect, useState } from 'react';
import { portfolioApi, siteSettingsApi } from '@/lib/api';
import type { PortfolioImage, PortfolioSettings, SiteSettings } from '@/lib/api';
import { Video } from 'lucide-react';
import { WatermarkOverlay } from '@/components/WatermarkOverlay';
import { isWatermarkConfigured } from '@/lib/watermark';

export function PortfolioSection() {
  const [settings, setSettings] = useState<PortfolioSettings | null>(null);
  const [images, setImages] = useState<PortfolioImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);

  useEffect(() => {
    portfolioApi.get().then(({ settings, images }) => {
      setSettings(settings);
      setImages(images);
      setLoading(false);
    });
    siteSettingsApi.get().then(setSiteSettings).catch(() => setSiteSettings(null));
  }, []);

  const watermarkReady = isWatermarkConfigured(siteSettings);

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
      <div className="mb-12">
        <h1 className="text-3xl md:text-5xl font-light tracking-tight mb-3">
          {settings?.title ?? 'Ausgewählte Arbeiten'}
        </h1>
        <p className="text-stone-400 max-w-2xl leading-relaxed">
          {settings?.description ?? ''}
        </p>
      </div>

      {images.length === 0 ? (
        <p className="text-stone-500 text-sm">Das Portfolio ist noch leer.</p>
      ) : (
        <div className="columns-1 md:columns-2 lg:columns-3 gap-6 space-y-6">
          {images.map((img) => {
            const watermarked = img.watermark_enabled && img.media_type !== 'video' && watermarkReady;
            return (
            <figure key={img.id} className="break-inside-avoid mb-6 group">
              <div className="overflow-hidden rounded-lg relative">
                {img.media_type === 'video' && img.video_url ? (
                  <video
                    src={img.video_url}
                    poster={img.image_url}
                    controls
                    className="w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                  />
                ) : (
                  <img
                    src={img.image_url}
                    alt={img.title}
                    loading="lazy"
                    onContextMenu={watermarked ? (e) => e.preventDefault() : undefined}
                    draggable={!watermarked}
                    className="w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                  />
                )}
                {watermarked && siteSettings && <WatermarkOverlay settings={siteSettings} size="sm" />}
                {img.media_type === 'video' && (
                  <div className="absolute top-3 right-3">
                    <div className="bg-black/60 backdrop-blur-sm px-2 py-1 rounded-full">
                      <Video className="w-3.5 h-3.5 text-white" />
                    </div>
                  </div>
                )}
              </div>
              {(img.title || img.description) && (
                <figcaption className="mt-3 px-1">
                  {img.title && <p className="text-sm font-medium text-stone-200">{img.title}</p>}
                  {img.description && <p className="text-xs text-stone-500 mt-1">{img.description}</p>}
                </figcaption>
              )}
            </figure>
            );
          })}
        </div>
      )}
    </section>
  );
}
