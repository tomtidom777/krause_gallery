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
    permalink_base_url = existing.permalink_base_url,
    watermark_mode = existing.watermark_mode,
    watermark_text = existing.watermark_text,
    watermark_image_url = existing.watermark_image_url,
  } = req.body ?? {};
  const mode = ['none', 'image', 'text'].includes(watermark_mode) ? watermark_mode : 'none';
  db.prepare(
    `UPDATE site_settings SET hero_title = ?, hero_subtitle = ?, about_title = ?, about_subtitle = ?,
       about_instagram = ?, about_email = ?, about_phone = ?, permalink_base_url = ?,
       watermark_mode = ?, watermark_text = ?, watermark_image_url = ?, updated_at = ? WHERE id = 1`,
  ).run(
    hero_title,
    hero_subtitle,
    about_title,
    about_subtitle,
    about_instagram,
    about_email,
    about_phone,
    (permalink_base_url || '').trim().replace(/\/+$/, ''),
    mode,
    watermark_text || '',
    watermark_image_url || '',
    new Date().toISOString(),
  );
  res.json(mapSiteSettings(getSettings()));
});
