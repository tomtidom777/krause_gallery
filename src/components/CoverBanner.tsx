import { paletteFor } from '@/lib/palette';

// Fallback "cover image" for a gallery that has no real cover photo set —
// a tasteful gradient banner built from the gallery's own name, venue and
// year, instead of a bare "no cover image" placeholder box.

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
