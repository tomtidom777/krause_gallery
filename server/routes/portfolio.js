import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { db } from '../db.js';
import { env } from '../env.js';
import { requireAdmin } from '../auth.js';
import { createImagePreview } from '../lib/media.js';
import { mapPortfolioFolder, mapPortfolioImage, mapPortfolioSettings } from '../lib/serialize.js';

const PORTFOLIO_UPLOAD_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  // Audio entries (MP3 & co.) are stored as uploaded, never resized.
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/ogg': '.ogg',
  // Videos are stored as uploaded too (no transcoding -- no ffmpeg here).
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-m4v': '.m4v',
  'video/ogg': '.ogv',
};
const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v', '.ogv']);
const extOf = (file) => path.extname(file.originalname).toLowerCase();
// .m4a can arrive as video/mp4 from some browsers, so the extension wins.
const isAudioUpload = (file) =>
  AUDIO_EXTENSIONS.has(extOf(file)) || (file.mimetype.startsWith('audio/') && !VIDEO_EXTENSIONS.has(extOf(file)));
const isVideoUpload = (file) =>
  !isAudioUpload(file) && (file.mimetype.startsWith('video/') || VIDEO_EXTENSIONS.has(extOf(file)));

const portfolioUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, env.uploadsDir),
    filename: (_req, file, cb) => {
      const own = extOf(file);
      // Keep a known audio/video extension as is (a browser may label .m4a
      // as video/mp4); otherwise derive it from the mime type.
      const ext = AUDIO_EXTENSIONS.has(own) || VIDEO_EXTENSIONS.has(own) ? own : PORTFOLIO_UPLOAD_TYPES[file.mimetype] ?? own;
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  // No file size limit on purpose (big showreel videos) -- the owner's own
  // admin uploads only. A reverse proxy in front may still have its own.
  fileFilter: (_req, file, cb) => {
    if (!PORTFOLIO_UPLOAD_TYPES[file.mimetype] && !isAudioUpload(file) && !isVideoUpload(file)) {
      cb(new Error('Nur Bilder (JPG, PNG, WEBP, GIF), Videos (MP4, MOV, WEBM) oder Audio (MP3, M4A, WAV, OGG) sind erlaubt.'));
      return;
    }
    cb(null, true);
  },
});

function getSettings() {
  return db.prepare('SELECT * FROM portfolio_settings WHERE id = 1').get();
}

function listImages() {
  return db.prepare('SELECT * FROM portfolio_images ORDER BY sort_order ASC, created_at ASC').all().map(mapPortfolioImage);
}

function listFolders() {
  return db
    .prepare('SELECT * FROM portfolio_folders ORDER BY sort_order ASC, created_at ASC')
    .all()
    .map(mapPortfolioFolder);
}

// A folder id from a request: must be an existing folder, '' / null = no
// folder. Returns undefined for an unknown id (-> 400).
function resolveFolderId(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  return db.prepare('SELECT id FROM portfolio_folders WHERE id = ?').get(raw) ? raw : undefined;
}

const idList = (value) => (Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []);

export const publicPortfolioRouter = express.Router();

publicPortfolioRouter.get('/portfolio', (_req, res) => {
  res.json({
    settings: mapPortfolioSettings(getSettings()),
    images: listImages(),
    folders: listFolders(),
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

// Dedicated upload endpoint for Portfolio photos uploaded from the admin's
// PC -- unlike the generic /admin/uploads endpoint (shared with cover
// images, the favicon and the site logo, which must stay untouched/full-
// resolution), this one always resizes the upload down to a web-friendly
// preview before it's ever used as image_url, same rationale and size cap
// as the gallery-photo preview (createImagePreview(), server/lib/media.js)
// -- the portfolio grid was otherwise loading full, untouched camera-
// resolution files just to render masonry-grid-sized crops. The raw
// upload is deleted once the resized version exists; if the file can't be
// decoded as an image at all, the raw upload is kept and used directly
// instead (same fallback as the gallery preview).
adminPortfolioRouter.post('/portfolio/upload', (req, res) => {
  portfolioUpload.single('file')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload fehlgeschlagen.' });
    }
    if (!req.file) return res.status(400).json({ error: 'Keine Datei erhalten.' });
    if (isAudioUpload(req.file)) {
      return res.status(201).json({ url: `/uploads/${req.file.filename}`, media_type: 'audio' });
    }
    if (isVideoUpload(req.file)) {
      return res.status(201).json({ url: `/uploads/${req.file.filename}`, media_type: 'video' });
    }

    try {
      const previewFilename = await createImagePreview(req.file.path, env.uploadsDir);
      if (previewFilename) {
        fs.rm(req.file.path, { force: true }, () => {});
        return res.status(201).json({ url: `/uploads/${previewFilename}` });
      }
      res.status(201).json({ url: `/uploads/${req.file.filename}` });
    } catch (procErr) {
      console.error('Portfolio-Vorschau fehlgeschlagen:', procErr);
      res.status(201).json({ url: `/uploads/${req.file.filename}` });
    }
  });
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
    caption = '',
  } = req.body ?? {};
  if (!image_url) return res.status(400).json({ error: 'image_url ist erforderlich.' });
  const folderId = resolveFolderId(req.body?.folder_id);
  if (folderId === undefined) return res.status(400).json({ error: 'Unbekannter Ordner.' });
  const maxOrderRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM portfolio_images').get();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO portfolio_images (id, title, description, image_url, sort_order, media_type, video_url, watermark_enabled, folder_id, caption, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    title,
    description,
    image_url,
    Number.isFinite(sort_order) ? sort_order : maxOrderRow.max_order + 1,
    media_type,
    media_type === 'video' || media_type === 'audio' ? video_url || image_url : null,
    watermark_enabled ? 1 : 0,
    folderId,
    String(caption ?? ''),
    new Date().toISOString(),
  );
  res.status(201).json(mapPortfolioImage(db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(id)));
});

// Folders. Specific /images/* routes are registered before /images/:id.
adminPortfolioRouter.post('/portfolio/folders', (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Name fehlt.' });
  const { last } = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS last FROM portfolio_folders').get();
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO portfolio_folders (id, name, sort_order, created_at) VALUES (?, ?, ?, ?)').run(
    id,
    name,
    last + 1,
    new Date().toISOString(),
  );
  res.status(201).json(mapPortfolioFolder(db.prepare('SELECT * FROM portfolio_folders WHERE id = ?').get(id)));
});

adminPortfolioRouter.put('/portfolio/folders/order', (req, res) => {
  const ids = idList(req.body?.folderIds);
  const update = db.prepare('UPDATE portfolio_folders SET sort_order = ? WHERE id = ?');
  ids.forEach((id, i) => update.run(i + 1, id));
  res.json(listFolders());
});

adminPortfolioRouter.put('/portfolio/folders/:id', (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Name fehlt.' });
  const result = db.prepare('UPDATE portfolio_folders SET name = ? WHERE id = ?').run(name, req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json(mapPortfolioFolder(db.prepare('SELECT * FROM portfolio_folders WHERE id = ?').get(req.params.id)));
});

// Deleting a folder never deletes its images -- they fall back to "Ohne Ordner".
adminPortfolioRouter.delete('/portfolio/folders/:id', (req, res) => {
  const result = db.prepare('DELETE FROM portfolio_folders WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  db.prepare('UPDATE portfolio_images SET folder_id = NULL WHERE folder_id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Move several entries into a folder (folder_id null = out of every folder).
adminPortfolioRouter.put('/portfolio/images/folder', (req, res) => {
  const ids = idList(req.body?.imageIds);
  const folderId = resolveFolderId(req.body?.folder_id);
  if (folderId === undefined) return res.status(400).json({ error: 'Unbekannter Ordner.' });
  const update = db.prepare('UPDATE portfolio_images SET folder_id = ? WHERE id = ?');
  for (const id of ids) update.run(folderId, id);
  res.json({ ok: true, images: listImages() });
});

// New order as the full list of ids (one request instead of pairwise swaps).
adminPortfolioRouter.put('/portfolio/images/order', (req, res) => {
  const ids = idList(req.body?.imageIds);
  const update = db.prepare('UPDATE portfolio_images SET sort_order = ? WHERE id = ?');
  ids.forEach((id, i) => update.run(i + 1, id));
  res.json({ ok: true, images: listImages() });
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
    caption = image.caption ?? '',
  } = req.body ?? {};
  const folderId = req.body && 'folder_id' in req.body ? resolveFolderId(req.body.folder_id) : image.folder_id ?? null;
  if (folderId === undefined) return res.status(400).json({ error: 'Unbekannter Ordner.' });
  db.prepare(
    `UPDATE portfolio_images SET title = ?, description = ?, image_url = ?, video_url = ?, media_type = ?, sort_order = ?, watermark_enabled = ?, folder_id = ?, caption = ?
     WHERE id = ?`,
  ).run(
    title,
    description,
    image_url,
    video_url,
    media_type,
    sort_order,
    watermark_enabled ? 1 : 0,
    folderId,
    String(caption ?? ''),
    image.id,
  );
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
