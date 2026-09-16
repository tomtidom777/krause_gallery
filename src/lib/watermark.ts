import type { SiteSettings, WatermarkPosition } from '@/lib/api';

export type WatermarkSettings = Pick<
  SiteSettings,
  'watermark_mode' | 'watermark_text' | 'watermark_image_url' | 'watermark_opacity' | 'watermark_position' | 'watermark_size'
>;

export function isWatermarkConfigured(settings: WatermarkSettings | null): boolean {
  if (!settings) return false;
  if (settings.watermark_mode === 'image') return !!settings.watermark_image_url;
  if (settings.watermark_mode === 'text') return !!settings.watermark_text.trim();
  return false;
}

/** Maps a 3x3 position grid choice to flexbox alignment classes. */
export const POSITION_ALIGN: Record<WatermarkPosition, { items: string; justify: string }> = {
  'top-left': { items: 'flex-start', justify: 'flex-start' },
  'top-center': { items: 'flex-start', justify: 'center' },
  'top-right': { items: 'flex-start', justify: 'flex-end' },
  'middle-left': { items: 'center', justify: 'flex-start' },
  'middle-center': { items: 'center', justify: 'center' },
  'middle-right': { items: 'center', justify: 'flex-end' },
  'bottom-left': { items: 'flex-end', justify: 'flex-start' },
  'bottom-center': { items: 'flex-end', justify: 'center' },
  'bottom-right': { items: 'flex-end', justify: 'flex-end' },
};

export const POSITION_LABELS: Record<WatermarkPosition, string> = {
  'top-left': 'Oben links',
  'top-center': 'Oben Mitte',
  'top-right': 'Oben rechts',
  'middle-left': 'Mitte links',
  'middle-center': 'Mitte',
  'middle-right': 'Mitte rechts',
  'bottom-left': 'Unten links',
  'bottom-center': 'Unten Mitte',
  'bottom-right': 'Unten rechts',
};
