import { isWatermarkConfigured, type WatermarkSettings } from '@/lib/watermark';

/**
 * Visual-only overlay (not baked into the file) — positioned over an
 * `position: relative` image container. Purely a deterrent, paired with
 * disabling the download paths for the same gallery (see GalleryView.tsx).
 */
export function WatermarkOverlay({ settings, size = 'sm' }: { settings: WatermarkSettings; size?: 'sm' | 'lg' }) {
  if (!isWatermarkConfigured(settings)) return null;

  return (
    <div
      className={`absolute inset-0 pointer-events-none flex items-end justify-end select-none ${
        size === 'lg' ? 'p-4 md:p-6' : 'p-2'
      }`}
      style={{ opacity: settings.watermark_opacity }}
      aria-hidden="true"
    >
      {settings.watermark_mode === 'image' ? (
        <img
          src={settings.watermark_image_url}
          alt=""
          draggable={false}
          className={`object-contain ${size === 'lg' ? 'max-w-[20%] max-h-[20%]' : 'max-w-[32%] max-h-[32%]'}`}
        />
      ) : (
        <span
          className={`text-white font-medium whitespace-nowrap drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)] ${
            size === 'lg' ? 'text-lg md:text-2xl' : 'text-[11px] sm:text-xs'
          }`}
        >
          {settings.watermark_text}
        </span>
      )}
    </div>
  );
}
