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

export function paletteFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

