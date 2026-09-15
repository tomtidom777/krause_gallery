// Fallback "cover image" for a gallery that has no real cover photo set —
// a tasteful gradient banner built from the gallery's own name, venue and
// year, instead of a bare "no cover image" placeholder box.

// A handful of dark, muted gradients (matching the site's near-black /
// stone aesthetic) picked deterministically per gallery, so the same
// gallery always renders the same banner.
const PALETTES = [
  'linear-gradient(135deg, #1c1917 0%, #3f2d1c 55%, #1c1917 100%)', // amber
  'linear-gradient(135deg, #18181b 0%, #1c2b28 55%, #18181b 100%)', // emerald
  'linear-gradient(135deg, #1c1917 0%, #2a2438 55%, #1c1917 100%)', // violet
  'linear-gradient(135deg, #18181b 0%, #22262e 55%, #18181b 100%)', // slate
  'linear-gradient(135deg, #1c1917 0%, #3a2020 55%, #1c1917 100%)', // rose
  'linear-gradient(135deg, #18181b 0%, #1e2a30 55%, #18181b 100%)', // teal
];

function paletteFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

function yearOf(date?: string): string {
  if (!date) return '';
  const year = new Date(date).getFullYear();
  return Number.isFinite(year) ? String(year) : '';
}

export function CoverBanner({
  name,
  venue,
  date,
  size = 'card',
  showText = true,
  className = '',
}: {
  name: string;
  venue?: string;
  date?: string;
  size?: 'card' | 'thumbnail';
  /** Hide the title/subtitle text — use when the surrounding layout already
   * renders its own caption on top of this banner (e.g. GalleryCard). */
  showText?: boolean;
  className?: string;
}) {
  const background = paletteFor(name || 'krause.productions');
  const subtitle = [venue, yearOf(date)].filter(Boolean).join(' · ');

  if (size === 'thumbnail') {
    return (
      <div style={{ background }} className={`flex items-center justify-center text-center px-1.5 ${className}`}>
        {showText && (
          <span className="text-[9px] leading-tight font-light tracking-wide text-stone-200 line-clamp-2">
            {name || 'Galerie'}
          </span>
        )}
      </div>
    );
  }

  return (
    <div style={{ background }} className={`flex items-center justify-center text-center px-6 ${className}`}>
      {showText && (
        <div>
          <h3 className="text-xl md:text-2xl font-light tracking-wide text-white">{name || 'Galerie'}</h3>
          {subtitle && (
            <p className="text-xs text-stone-400 tracking-[0.15em] uppercase mt-2">{subtitle}</p>
          )}
        </div>
      )}
    </div>
  );
}
