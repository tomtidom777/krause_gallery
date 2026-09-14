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
  const { title = '', description = '', image_url, video_url = null, media_type = 'photo', sort_order } = req.body ?? {};
  if (!image_url) return res.status(400).json({ error: 'image_url ist erforderlich.' });
  const maxOrderRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM portfolio_images').get();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO portfolio_images (id, title, description, image_url, sort_order, media_type, video_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    title,
    description,
    image_url,
    Number.isFinite(sort_order) ? sort_order : maxOrderRow.max_order + 1,
    media_type,
    media_type === 'video' ? video_url || image_url : null,
    new Date().toISOString(),
  );
  res.status(201).json(mapPortfolioImage(db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(id)));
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
  } = req.body ?? {};
  db.prepare(
    `UPDATE portfolio_images SET title = ?, description = ?, image_url = ?, video_url = ?, media_type = ?, sort_order = ?
     WHERE id = ?`,
  ).run(title, description, image_url, video_url, media_type, sort_order, image.id);
  res.json(mapPortfolioImage(db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(image.id)));
});

adminPortfolioRouter.delete('/portfolio/images/:id', (req, res) => {
  const result = db.prepare('DELETE FROM portfolio_images WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});
