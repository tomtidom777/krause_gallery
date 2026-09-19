import { isWatermarkConfigured, POSITION_ALIGN, type WatermarkSettings } from '@/lib/watermark';

/**
 * Visual-only overlay (not baked into the file) — positioned over a
 * `position: relative` image container. Purely a deterrent, paired with
 * disabling the download paths for the same gallery (see GalleryView.tsx).
 *
 * Sized with CSS container query units (cqw) so the watermark's size is
 * always a true percentage of *this specific image's* rendered width, not
 * a couple of fixed viewport breakpoints — the previous fixed-size
 * approach looked inconsistent across a masonry grid of differently
 * sized/cropped photos. Width, not height, is the basis: these grids
 * (GalleryView.tsx, PortfolioSection.tsx) render photos at a fixed column
 * width with height following each photo's own aspect ratio, so sizing by
 * height made landscape photos (shorter render height) get a visibly
 * smaller watermark than portrait ones (taller) at the very same column
 * width — width is the dimension that's actually consistent across
 * differently-oriented photos there. The `cqh`-based cap below only
 * guards the rare extreme-panorama case where a very short/wide photo
 * would otherwise let the watermark overflow its own height.
 * `container-type: size` on this element is safe here specifically
 * because the element is absolutely positioned with `inset: 0` (its box
 * comes from the parent via that, not from its own content), so
 * containment doesn't fight anything.
 */
export function WatermarkOverlay({ settings }: { settings: WatermarkSettings }) {
  if (!isWatermarkConfigured(settings)) return null;

  const align = POSITION_ALIGN[settings.watermark_position];
  const sizeCqw = `${settings.watermark_size}cqw`;

  return (
    <div
      className="absolute inset-0 pointer-events-none select-none flex"
      style={{
        containerType: 'size',
        opacity: settings.watermark_opacity,
        alignItems: align.items,
        justifyContent: align.justify,
        padding: '3cqmin',
      }}
      aria-hidden="true"
    >
      {settings.watermark_mode === 'image' ? (
        <img
          src={settings.watermark_image_url}
          alt=""
          draggable={false}
          style={{ height: `min(${sizeCqw}, 60cqh)`, width: 'auto', maxWidth: '90cqw' }}
          className="object-contain"
        />
      ) : (
        <span
          className="text-white font-medium whitespace-nowrap drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]"
          style={{ fontSize: `min(${sizeCqw}, 45cqh)`, lineHeight: 1 }}
        >
          {settings.watermark_text}
        </span>
      )}
    </div>
  );
}
