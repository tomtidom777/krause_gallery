import type { SiteSettings } from '@/lib/api';

export type WatermarkSettings = Pick<
  SiteSettings,
  'watermark_mode' | 'watermark_text' | 'watermark_image_url' | 'watermark_opacity'
>;

export function isWatermarkConfigured(settings: WatermarkSettings | null): boolean {
  if (!settings) return false;
  if (settings.watermark_mode === 'image') return !!settings.watermark_image_url;
  if (settings.watermark_mode === 'text') return !!settings.watermark_text.trim();
  return false;
}
