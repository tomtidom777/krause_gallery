import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db } from '../db.js';
import { requireAdmin } from '../auth.js';
import { mapGallery, mapPhoto } from '../lib/serialize.js';

const GALLERY_SELECT = `
  SELECT g.*,
    (SELECT COUNT(*) FROM gallery_photos p WHERE p.gallery_id = g.id) AS photo_count,
    EXISTS(SELECT 1 FROM gallery_secrets s WHERE s.gallery_id = g.id) AS is_protected,
    (SELECT token FROM gallery_links l WHERE l.gallery_id = g.id) AS share_token
  FROM galleries g
`;

function getGalleryRow(id) {
  return db.prepare(`${GALLERY_SELECT} WHERE g.id = ?`).get(id);
}

function isProtected(galleryId) {
  return !!db.prepare('SELECT 1 FROM gallery_secrets WHERE gallery_id = ?').get(galleryId);
}

function listPhotos(galleryId) {
  return db
    .prepare('SELECT * FROM gallery_photos WHERE gallery_id = ? ORDER BY sort_order ASC')
    .all(galleryId)
    .map(mapPhoto);
}

// ---------------------------------------------------------------------------
// Public routes
// ---------------------------------------------------------------------------

export const publicGalleriesRouter = express.Router();

publicGalleriesRouter.get('/galleries', (_req, res) => {
  // Unlisted galleries are still reachable (via their share link, or the
  // admin), they're just excluded from this public overview.
  const rows = db
    .prepare(`${GALLERY_SELECT} WHERE g.published = 1 AND g.unlisted = 0 ORDER BY g.date DESC`)
    .all();
  res.json(rows.map(mapGallery));
});

publicGalleriesRouter.get('/galleries/:id/photos', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery || !gallery.published) return res.status(404).json({ error: 'not_found' });
  if (gallery.is_protected) {
    return res.status(401).json({ error: 'password_required' });
  }
  res.json(listPhotos(gallery.id));
});

publicGalleriesRouter.post('/galleries/:id/unlock', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery || !gallery.published) return res.status(404).json({ error: 'not_found' });
  const secret = db
    .prepare('SELECT password_hash FROM gallery_secrets WHERE gallery_id = ?')
    .get(gallery.id);
  if (!secret) {
    // Not protected — behave like a normal fetch.
    return res.json({ photos: listPhotos(gallery.id) });
  }
  const password = String(req.body?.password ?? '');
  if (!password || !bcrypt.compareSync(password, secret.password_hash)) {
    return res.status(401).json({ error: 'invalid_password' });
  }
  res.json({ photos: listPhotos(gallery.id) });
});

publicGalleriesRouter.get('/gallery-links/:token', (req, res) => {
  const link = db.prepare('SELECT gallery_id FROM gallery_links WHERE token = ?').get(req.params.token);
  if (!link) return res.status(404).json({ error: 'not_found' });
  const gallery = getGalleryRow(link.gallery_id);
  if (!gallery || !gallery.published) return res.status(404).json({ error: 'not_found' });
  res.json(mapGallery(gallery));
});

// ---------------------------------------------------------------------------
// Admin routes
// ---------------------------------------------------------------------------

export const adminGalleriesRouter = express.Router();
adminGalleriesRouter.use(requireAdmin);

adminGalleriesRouter.get('/galleries', (_req, res) => {
  const rows = db.prepare(`${GALLERY_SELECT} ORDER BY g.date DESC`).all();
  res.json(rows.map(mapGallery));
});

adminGalleriesRouter.post('/galleries', (req, res) => {
  const {
    name,
    date,
    venue = '',
    description = '',
    cover_url = '',
    published = false,
    unlisted = false,
    drive_folder_id = null,
  } = req.body ?? {};
  if (!name || !date) return res.status(400).json({ error: 'name und date sind erforderlich.' });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO galleries (id, name, date, venue, description, cover_url, published, unlisted, drive_folder_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, name, date, venue, description, cover_url, published ? 1 : 0, unlisted ? 1 : 0, drive_folder_id || null, now, now);
  res.status(201).json(mapGallery(getGalleryRow(id)));
});

adminGalleriesRouter.put('/galleries/:id', (req, res) => {
  const existing = getGalleryRow(req.params.id);
  if (!existing) return res.status(404).json({ error: 'not_found' });
  const {
    name = existing.name,
    date = existing.date,
    venue = existing.venue,
    description = existing.description,
    cover_url = existing.cover_url,
    published = !!existing.published,
    unlisted = !!existing.unlisted,
    drive_folder_id = existing.drive_folder_id,
  } = req.body ?? {};
  db.prepare(
    `UPDATE galleries SET name = ?, date = ?, venue = ?, description = ?, cover_url = ?, published = ?, unlisted = ?, drive_folder_id = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    name,
    date,
    venue,
    description,
    cover_url,
    published ? 1 : 0,
    unlisted ? 1 : 0,
    drive_folder_id || null,
    new Date().toISOString(),
    req.params.id,
  );
  res.json(mapGallery(getGalleryRow(req.params.id)));
});

adminGalleriesRouter.delete('/galleries/:id', (req, res) => {
  const result = db.prepare('DELETE FROM galleries WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

adminGalleriesRouter.put('/galleries/:id/password', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  const password = String(req.body?.password ?? '');
  const now = new Date().toISOString();
  if (!password) {
    db.prepare('DELETE FROM gallery_secrets WHERE gallery_id = ?').run(gallery.id);
    return res.json({ protected: false });
  }
  const hash = bcrypt.hashSync(password, 10);
  db.prepare(
    `INSERT INTO gallery_secrets (gallery_id, password_hash, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (gallery_id) DO UPDATE SET password_hash = excluded.password_hash, updated_at = excluded.updated_at`,
  ).run(gallery.id, hash, now);
  res.json({ protected: true });
});

adminGalleriesRouter.post('/galleries/:id/link', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  const existing = db.prepare('SELECT * FROM gallery_links WHERE gallery_id = ?').get(gallery.id);
  const token = existing?.token ?? crypto.randomUUID();
  const id = existing?.id ?? crypto.randomUUID();
  db.prepare(
    `INSERT INTO gallery_links (id, gallery_id, token, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (gallery_id) DO UPDATE SET token = excluded.token`,
  ).run(id, gallery.id, token, new Date().toISOString());
  res.json({ token });
});

adminGalleriesRouter.delete('/galleries/:id/link', (req, res) => {
  db.prepare('DELETE FROM gallery_links WHERE gallery_id = ?').run(req.params.id);
  res.json({ ok: true });
});

adminGalleriesRouter.get('/galleries/:id/photos', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  res.json(listPhotos(gallery.id));
});

adminGalleriesRouter.post('/galleries/:id/photos', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  const {
    title = '',
    preview_url,
    original_url,
    video_url = null,
    media_type = 'photo',
    sort_order,
  } = req.body ?? {};
  if (!preview_url || !original_url) {
    return res.status(400).json({ error: 'preview_url und original_url sind erforderlich.' });
  }
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM gallery_photos WHERE gallery_id = ?')
    .get(gallery.id);
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO gallery_photos (id, gallery_id, title, preview_url, original_url, sort_order, media_type, video_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    gallery.id,
    title,
    preview_url,
    original_url,
    Number.isFinite(sort_order) ? sort_order : maxOrderRow.max_order + 1,
    media_type,
    media_type === 'video' ? video_url || original_url : null,
    new Date().toISOString(),
  );
  res.status(201).json(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(id)));
});

adminGalleriesRouter.put('/galleries/:id/photos/:photoId', (req, res) => {
  const photo = db
    .prepare('SELECT * FROM gallery_photos WHERE id = ? AND gallery_id = ?')
    .get(req.params.photoId, req.params.id);
  if (!photo) return res.status(404).json({ error: 'not_found' });
  const {
    title = photo.title,
    preview_url = photo.preview_url,
    original_url = photo.original_url,
    video_url = photo.video_url,
    media_type = photo.media_type,
    sort_order = photo.sort_order,
  } = req.body ?? {};
  db.prepare(
    `UPDATE gallery_photos SET title = ?, preview_url = ?, original_url = ?, video_url = ?, media_type = ?, sort_order = ?
     WHERE id = ?`,
  ).run(title, preview_url, original_url, video_url, media_type, sort_order, photo.id);
  res.json(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(photo.id)));
});

adminGalleriesRouter.delete('/galleries/:id/photos/:photoId', (req, res) => {
  const result = db
    .prepare('DELETE FROM gallery_photos WHERE id = ? AND gallery_id = ?')
    .run(req.params.photoId, req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

export { getGalleryRow, isProtected, listPhotos };
