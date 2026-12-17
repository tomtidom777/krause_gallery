import { Music } from 'lucide-react';
import { paletteFor } from '@/lib/palette';
import { ownCoverUrl } from '@/lib/media';

/**
 * Generated "MP3 display" cover for an audio entry without its own image:
 * a dark gradient (same palette family as CoverBanner) with a note icon, a
 * decorative waveform derived from the title, and the title itself. Scales
 * with its box via container query units, so it works from a 80px admin
 * thumbnail up to the lightbox.
 */
export function AudioCover({ title, className = '' }: { title: string; className?: string }) {
  const seed = title || 'Audio';
  const bars = waveform(seed, 28);
  return (
    <div
      style={{ background: paletteFor(seed), containerType: 'size' }}
      className={`relative overflow-hidden select-none ${className}`}
      aria-label={`Audio: ${title}`}
      role="img"
    >
      <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ gap: '6cqmin', padding: '8cqmin' }}>
        <div
          className="rounded-full border border-white/20 bg-white/5 flex items-center justify-center"
          style={{ width: '26cqmin', height: '26cqmin' }}
        >
          <Music className="text-stone-200" style={{ width: '12cqmin', height: '12cqmin' }} />
        </div>
        <div className="flex items-center w-full justify-center" style={{ gap: '1.2cqmin', height: '16cqmin' }}>
          {bars.map((h, i) => (
            <span
              key={i}
              className="rounded-full bg-stone-300/60"
              style={{ width: '1.6cqmin', height: `${Math.round(h * 100)}%` }}
            />
          ))}
        </div>
        {title && (
          <p
            className="text-stone-200 font-light text-center leading-tight line-clamp-2 max-w-full break-words"
            style={{ fontSize: 'max(9px, 6.5cqmin)' }}
          >
            {title}
          </p>
        )}
      </div>
    </div>
  );
}

/** Deterministic pseudo-waveform (0.15..1) so the same title always looks the same. */
function waveform(seed: string, count: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    const envelope = Math.sin((Math.PI * (i + 0.5)) / count); // taller in the middle
    out.push(0.15 + 0.85 * envelope * (0.35 + 0.65 * ((h % 1000) / 1000)));
  }
  return out;
}

/** The artwork of an audio entry: its own cover image if it has one, else the generated cover. */
export function AudioArtwork({
  title,
  previewUrl,
  mediaUrls,
  className = '',
  imgClassName = '',
}: {
  title: string;
  previewUrl: string | null | undefined;
  /** The audio file URL(s) -- a preview pointing at one of them means "no own cover". */
  mediaUrls: (string | null | undefined)[];
  className?: string;
  imgClassName?: string;
}) {
  const cover = ownCoverUrl(previewUrl, ...mediaUrls);
  return cover ? (
    <img src={cover} alt={title} loading="lazy" className={`object-cover ${className} ${imgClassName}`} />
  ) : (
    <AudioCover title={title} className={className} />
  );
}

/** Square artwork with a native audio player underneath. */
export function AudioTile({
  title,
  previewUrl,
  audioUrl,
  originalUrl,
  className = '',
  onArtworkClick,
}: {
  title: string;
  previewUrl: string | null | undefined;
  audioUrl: string;
  originalUrl?: string | null;
  className?: string;
  /** e.g. open the lightbox */
  onArtworkClick?: () => void;
}) {
  return (
    <div className={`bg-[#141414] ${className}`}>
      <div onClick={onArtworkClick} className={onArtworkClick ? 'cursor-zoom-in' : undefined}>
        <AudioArtwork
          title={title}
          previewUrl={previewUrl}
          mediaUrls={[audioUrl, originalUrl]}
          className="w-full aspect-square block"
        />
      </div>
      <audio src={audioUrl} controls preload="metadata" className="w-full block" />
    </div>
  );
}
