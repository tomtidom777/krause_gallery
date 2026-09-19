import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db.js';
import { requireAdmin } from '../auth.js';
import { mapPortfolioImage, mapPortfolioSettings } from '../lib/serialize.js';

function getSettings() {
  return db.prepare('SELECT * FROM portfolio_settings WHERE id = 1').get();
}

function listImages() {
  return db.prepare('SELECT * FROM portfolio_images ORDER BY sort_order ASC').all().map(mapPortfolioImage);
}

export const publicPortfolioRouter = express.Router();

publicPortfolioRouter.get('/portfolio', (_req, res) => {
  res.json({
    settings: mapPortfolioSettings(getSettings()),
    images: listImages(),
  });
});

export const adminPortfolioRouter = express.Router();
adminPortfolioRouter.use(requireAdmin);

adminPortfolioRouter.put('/portfolio/settings', (req, res) => {
  const { title = '', description = '' } = req.body ?? {};
  db.prepare(
    `INSERT INTO portfolio_settings (id, title, description, updated_at) VALUES (1, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET title = excluded.title, description = excluded.description, updated_at = excluded.updated_at`,
  ).run(title, description, new Date().toISOString());
  res.json(mapPortfolioSettings(getSettings()));
});

adminPortfolioRouter.post('/portfolio/images', (req, res) => {
  const {
    title = '',
    description = '',
    image_url,
    video_url = null,
    media_type = 'photo',
    sort_order,
    watermark_enabled = false,
  } = req.body ?? {};
  if (!image_url) return res.status(400).json({ error: 'image_url ist erforderlich.' });
  const maxOrderRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM portfolio_images').get();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO portfolio_images (id, title, description, image_url, sort_order, media_type, video_url, watermark_enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    title,
    description,
    image_url,
    Number.isFinite(sort_order) ? sort_order : maxOrderRow.max_order + 1,
    media_type,
    media_type === 'video' ? video_url || image_url : null,
    watermark_enabled ? 1 : 0,
    new Date().toISOString(),
  );
  res.status(201).json(mapPortfolioImage(db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(id)));
});

// Registered before the /:id route below so "watermark-all" isn't swallowed
// by the :id param.
adminPortfolioRouter.put('/portfolio/images/watermark-all', (req, res) => {
  const enabled = req.body?.enabled ? 1 : 0;
  db.prepare('UPDATE portfolio_images SET watermark_enabled = ?').run(enabled);
  res.json({ ok: true, images: listImages() });
});

adminPortfolioRouter.put('/portfolio/images/:id', (req, res) => {
  const image = db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(req.params.id);
  if (!image) return res.status(404).json({ error: 'not_found' });
  const {
    title = image.title,
    description = image.description,
    image_url = image.image_url,
    video_url = image.video_url,
    media_type = image.media_type,
    sort_order = image.sort_order,
    watermark_enabled = !!image.watermark_enabled,
  } = req.body ?? {};
  db.prepare(
    `UPDATE portfolio_images SET title = ?, description = ?, image_url = ?, video_url = ?, media_type = ?, sort_order = ?, watermark_enabled = ?
     WHERE id = ?`,
  ).run(title, description, image_url, video_url, media_type, sort_order, watermark_enabled ? 1 : 0, image.id);
  res.json(mapPortfolioImage(db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(image.id)));
});

// Batch delete -- distinct route from /images/:id below (no id segment),
// so removing several entries at once doesn't need one request per entry.
adminPortfolioRouter.delete('/portfolio/images', (req, res) => {
  const ids = Array.isArray(req.body?.imageIds) ? req.body.imageIds.filter((id) => typeof id === 'string') : [];
  if (ids.length === 0) return res.status(400).json({ error: 'missing_image_ids' });
  const placeholders = ids.map(() => '?').join(',');
  const result = db.prepare(`DELETE FROM portfolio_images WHERE id IN (${placeholders})`).run(...ids);
  res.json({ ok: true, deleted: result.changes });
});

adminPortfolioRouter.delete('/portfolio/images/:id', (req, res) => {
  const result = db.prepare('DELETE FROM portfolio_images WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});
