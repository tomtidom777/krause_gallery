import express from 'express';
import { db } from '../db.js';
import { requireAdmin } from '../auth.js';
import { mapSiteSettings } from '../lib/serialize.js';

function getSettings() {
  return db.prepare('SELECT * FROM site_settings WHERE id = 1').get();
}

export const publicSettingsRouter = express.Router();

publicSettingsRouter.get('/site-settings', (_req, res) => {
  res.json(mapSiteSettings(getSettings()));
});

export const adminSettingsRouter = express.Router();
adminSettingsRouter.use(requireAdmin);

adminSettingsRouter.put('/site-settings', (req, res) => {
  const existing = getSettings();
  const {
    hero_title = existing.hero_title,
    hero_subtitle = existing.hero_subtitle,
    about_title = existing.about_title,
    about_subtitle = existing.about_subtitle,
    about_instagram = existing.about_instagram,
    about_email = existing.about_email,
    about_phone = existing.about_phone,
    about_whatsapp = existing.about_whatsapp,
    home_name = existing.home_name,
    home_location = existing.home_location,
    home_tagline = existing.home_tagline,
    permalink_base_url = existing.permalink_base_url,
    watermark_mode = existing.watermark_mode,
    watermark_text = existing.watermark_text,
    watermark_image_url = existing.watermark_image_url,
    watermark_opacity = existing.watermark_opacity,
    watermark_position = existing.watermark_position,
    watermark_size = existing.watermark_size,
    drive_cache_quota_mb = existing.drive_cache_quota_mb,
    impressum_text = existing.impressum_text,
    favicon_url = existing.favicon_url,
    logo_url = existing.logo_url,
    datenschutz_text = existing.datenschutz_text,
    site_title = existing.site_title,
  } = req.body ?? {};
  const mode = ['none', 'image', 'text'].includes(watermark_mode) ? watermark_mode : 'none';
  const opacity = Number.isFinite(Number(watermark_opacity)) ? Math.min(1, Math.max(0.1, Number(watermark_opacity))) : 0.5;
  const VALID_POSITIONS = [
    'top-left', 'top-center', 'top-right',
    'middle-left', 'middle-center', 'middle-right',
    'bottom-left', 'bottom-center', 'bottom-right',
  ];
  const position = VALID_POSITIONS.includes(watermark_position) ? watermark_position : 'bottom-right';
  const size = Number.isFinite(Number(watermark_size)) ? Math.min(50, Math.max(3, Number(watermark_size))) : 15;
  const cacheQuotaMb = Number.isFinite(Number(drive_cache_quota_mb))
    ? Math.min(100_000, Math.max(100, Math.round(Number(drive_cache_quota_mb))))
    : 5120;
  db.prepare(
    `UPDATE site_settings SET hero_title = ?, hero_subtitle = ?, about_title = ?, about_subtitle = ?,
       about_instagram = ?, about_email = ?, about_phone = ?, about_whatsapp = ?,
       home_name = ?, home_location = ?, home_tagline = ?, permalink_base_url = ?,
       watermark_mode = ?, watermark_text = ?, watermark_image_url = ?, watermark_opacity = ?,
       watermark_position = ?, watermark_size = ?, drive_cache_quota_mb = ?, impressum_text = ?,
       favicon_url = ?, logo_url = ?, datenschutz_text = ?, site_title = ?, updated_at = ? WHERE id = 1`,
  ).run(
    hero_title,
    hero_subtitle,
    about_title,
    about_subtitle,
    about_instagram,
    about_email,
    about_phone,
    about_whatsapp || '',
    home_name || '',
    home_location || '',
    home_tagline || '',
    (permalink_base_url || '').trim().replace(/\/+$/, ''),
    mode,
    watermark_text || '',
    watermark_image_url || '',
    opacity,
    position,
    size,
    cacheQuotaMb,
    impressum_text || '',
    (favicon_url || '').trim(),
    (logo_url || '').trim(),
    datenschutz_text || '',
    (site_title || '').trim() || 'KRAUSE Gallery — krause.productions',
    new Date().toISOString(),
  );
  res.json(mapSiteSettings(getSettings()));
});
