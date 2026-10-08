import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { db } from '../db.js';
import { env } from '../env.js';
import { requireAdmin, timingSafeEqual } from '../auth.js';
import { mapGallery, mapPhoto, mapGalleryDriveFolder } from '../lib/serialize.js';
import {
  ensureGalleryMediaFolder,
  deleteMediaFileIfLocal,
  deleteGalleryMediaFolder,
  generatePreviewsInBackground,
} from '../lib/media.js';
import { syncDriveFolder } from '../lib/driveSync.js';
import { logActivity } from '../lib/activity.js';

// first_photo_url backs mapGallery()'s display_cover_url fallback (used
// when auto_cover_banner is turned off and no explicit cover_url is set).
const GALLERY_SELECT = `
  SELECT g.*,
    (SELECT COUNT(*) FROM gallery_photos p WHERE p.gallery_id = g.id) AS photo_count,
    EXISTS(SELECT 1 FROM gallery_secrets s WHERE s.gallery_id = g.id) AS is_protected,
    (SELECT token FROM gallery_links l WHERE l.gallery_id = g.id) AS share_token,
    (SELECT preview_url FROM gallery_photos p WHERE p.gallery_id = g.id ORDER BY p.sort_order ASC LIMIT 1) AS first_photo_url
  FROM galleries g
`;

// Admin-only variant: also exposes the gallery's plain-text share password
// (see gallery_secrets.password_plain) so it can be looked back up in the
// admin UI -- never used by the public routes above.
const ADMIN_GALLERY_SELECT = `
  SELECT g.*,
    (SELECT COUNT(*) FROM gallery_photos p WHERE p.gallery_id = g.id) AS photo_count,
    EXISTS(SELECT 1 FROM gallery_secrets s WHERE s.gallery_id = g.id) AS is_protected,
    (SELECT token FROM gallery_links l WHERE l.gallery_id = g.id) AS share_token,
    (SELECT password_plain FROM gallery_secrets s WHERE s.gallery_id = g.id) AS password_plain,
    (SELECT preview_url FROM gallery_photos p WHERE p.gallery_id = g.id ORDER BY p.sort_order ASC LIMIT 1) AS first_photo_url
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
  // The site's own admin password also works as a master key here, on top
  // of the gallery's own share password -- lets the admin preview/open any
  // protected gallery (e.g. from a phone, not logged into the full admin
  // panel) without having to know or look up that gallery's specific
  // password. Both checks run unconditionally rather than short-circuiting,
  // so a wrong guess takes the same time either way.
  const matchesGalleryPassword = password !== '' && bcrypt.compareSync(password, secret.password_hash);
  const matchesAdminPassword = password !== '' && timingSafeEqual(password, env.adminPassword);
  if (!matchesGalleryPassword && !matchesAdminPassword) {
    return res.status(401).json({ error: 'invalid_password' });
  }
  // Logged whenever the gallery's own real password was used to unlock it
  // -- including by the admin, logged in or not: typing the actual
  // client-facing password is a real unlock, worth seeing in the feed (e.g.
  // to confirm a password you just set/shared actually works). Only the
  // admin-master-password shortcut above is excluded, since that's never
  // meant to represent a real visitor interaction.
  if (!matchesAdminPassword) {
    logActivity('gallery_unlock', { galleryId: gallery.id, galleryName: gallery.name });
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
  const rows = db.prepare(`${ADMIN_GALLERY_SELECT} ORDER BY g.date DESC`).all();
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
    auto_cover_banner = true,
  } = req.body ?? {};
  if (!name || !date) return res.status(400).json({ error: 'name und date sind erforderlich.' });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO galleries (id, name, date, venue, description, cover_url, published, unlisted, drive_folder_id, auto_cover_banner, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    name,
    date,
    venue,
    description,
    cover_url,
    published ? 1 : 0,
    unlisted ? 1 : 0,
    drive_folder_id || null,
    auto_cover_banner ? 1 : 0,
    now,
    now,
  );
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
    auto_cover_banner = !!existing.auto_cover_banner,
  } = req.body ?? {};
  db.prepare(
    `UPDATE galleries SET name = ?, date = ?, venue = ?, description = ?, cover_url = ?, published = ?, unlisted = ?, drive_folder_id = ?, auto_cover_banner = ?, updated_at = ?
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
    auto_cover_banner ? 1 : 0,
    new Date().toISOString(),
    req.params.id,
  );
  res.json(mapGallery(getGalleryRow(req.params.id)));
});

adminGalleriesRouter.delete('/galleries/:id', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  const result = db.prepare('DELETE FROM galleries WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  // gallery_photos rows are gone via ON DELETE CASCADE; clean up the actual
  // uploaded files too so they don't pile up as orphans.
  deleteGalleryMediaFolder(gallery?.media_folder);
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
    `INSERT INTO gallery_secrets (gallery_id, password_hash, password_plain, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (gallery_id) DO UPDATE SET password_hash = excluded.password_hash,
       password_plain = excluded.password_plain, updated_at = excluded.updated_at`,
  ).run(gallery.id, hash, password, now);
  res.json({ protected: true, password });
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

// ---------------------------------------------------------------------------
// Local media upload — an alternative/parallel source to Google Drive.
// Files land in env.mediaDir/<gallery folder>/ and are inserted into
// gallery_photos exactly like Drive-sourced rows (same unified photo list).
// ---------------------------------------------------------------------------

const MEDIA_MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
};

const mediaUpload = multer({
  storage: multer.diskStorage({
    // node:sqlite is synchronous, so this lookup + the folder-name
    // assignment it triggers can happen right here without going async.
    destination: (req, _file, cb) => {
      const gallery = getGalleryRow(req.params.id);
      if (!gallery) return cb(new Error('Galerie nicht gefunden.'));
      try {
        const folderName = ensureGalleryMediaFolder(gallery);
        cb(null, path.join(env.mediaDir, folderName));
      } catch (err) {
        cb(err);
      }
    },
    filename: (_req, file, cb) => {
      const ext = MEDIA_MIME_EXT[file.mimetype] ?? path.extname(file.originalname) ?? '';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB — generous for video
  fileFilter: (_req, file, cb) => {
    if (!MEDIA_MIME_EXT[file.mimetype]) {
      cb(new Error(`Dateityp ${file.mimetype} wird nicht unterstützt (JPG, PNG, WEBP, GIF, MP4, MOV, WEBM).`));
      return;
    }
    cb(null, true);
  },
});

adminGalleriesRouter.post('/galleries/:id/media-upload', (req, res) => {
  if (!getGalleryRow(req.params.id)) return res.status(404).json({ error: 'not_found' });

  // 300 files -- generous for a full event shoot uploaded as one batch,
  // matching what a folder-of-photos upload from the admin's PC actually
  // looks like in practice.
  mediaUpload.array('files', 300)(req, res, async (err) => {
    if (err) {
      const message =
        err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
          ? 'Datei ist zu groß (maximal 200 MB).'
          : err.message || 'Upload fehlgeschlagen.';
      return res.status(400).json({ error: message });
    }

    // Re-fetch: the destination callback above may have just assigned
    // media_folder for the first time.
    const gallery = getGalleryRow(req.params.id);
    const files = req.files ?? [];
    if (files.length === 0) return res.status(400).json({ error: 'Keine Dateien erhalten.' });

    try {
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM gallery_photos WHERE gallery_id = ?')
        .get(gallery.id);
      const insertStmt = db.prepare(
        `INSERT INTO gallery_photos (id, gallery_id, title, preview_url, original_url, sort_order, media_type, video_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const now = new Date().toISOString();
      const destDir = path.join(env.mediaDir, gallery.media_folder);

      // Insert every row immediately with its own original as the (interim)
      // preview_url -- no per-file image decoding here. Resizing a batch of
      // full camera-resolution photos with Jimp (pure-JS, no native image
      // library -- see server/lib/media.js) can take several seconds per
      // photo, and doing that inline for a whole folder used to make this
      // response itself slow enough to trip a reverse proxy's own gateway
      // timeout (504) well before the upload transfer was ever the
      // bottleneck. The real, resized previews are generated afterward in
      // the background (generatePreviewsInBackground below) and swapped in
      // once ready; until then the grid just loads the originals, same as
      // the existing fallback for a file Jimp can't decode at all.
      const photos = [];
      const previewJobs = [];
      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        const isVideo = file.mimetype.startsWith('video/');
        const url = `/media/${gallery.media_folder}/${file.filename}`;
        const id = crypto.randomUUID();
        insertStmt.run(
          id,
          gallery.id,
          file.originalname.replace(/\.[^/.]+$/, ''),
          url,
          url,
          maxOrderRow.max_order + idx + 1,
          isVideo ? 'video' : 'photo',
          isVideo ? url : null,
          now,
        );
        if (!isVideo) previewJobs.push({ id, filePath: file.path });
        photos.push(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(id)));
      }

      res.status(201).json({ inserted: photos.length, photos });
      generatePreviewsInBackground(previewJobs, destDir, gallery.media_folder).catch((bgErr) => {
        console.error('Hintergrund-Vorschau-Generierung fehlgeschlagen:', bgErr);
      });
    } catch (procErr) {
      console.error('media-upload Verarbeitung fehlgeschlagen:', procErr);
      res.status(500).json({ error: 'Verarbeitung der hochgeladenen Dateien fehlgeschlagen.' });
    }
  });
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
    watermark_enabled = false,
  } = req.body ?? {};
  if (!preview_url || !original_url) {
    return res.status(400).json({ error: 'preview_url und original_url sind erforderlich.' });
  }
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM gallery_photos WHERE gallery_id = ?')
    .get(gallery.id);
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO gallery_photos (id, gallery_id, title, preview_url, original_url, sort_order, media_type, video_url, watermark_enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    gallery.id,
    title,
    preview_url,
    original_url,
    Number.isFinite(sort_order) ? sort_order : maxOrderRow.max_order + 1,
    media_type,
    media_type === 'video' ? video_url || original_url : null,
    watermark_enabled ? 1 : 0,
    new Date().toISOString(),
  );
  res.status(201).json(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(id)));
});

// Registered before the /:photoId route below so "watermark-all" isn't
// swallowed by the :photoId param.
adminGalleriesRouter.put('/galleries/:id/photos/watermark-all', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  const enabled = req.body?.enabled ? 1 : 0;
  db.prepare('UPDATE gallery_photos SET watermark_enabled = ? WHERE gallery_id = ?').run(enabled, gallery.id);
  res.json({ ok: true, photos: listPhotos(gallery.id) });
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
    watermark_enabled = !!photo.watermark_enabled,
  } = req.body ?? {};
  db.prepare(
    `UPDATE gallery_photos SET title = ?, preview_url = ?, original_url = ?, video_url = ?, media_type = ?, sort_order = ?, watermark_enabled = ?
     WHERE id = ?`,
  ).run(title, preview_url, original_url, video_url, media_type, sort_order, watermark_enabled ? 1 : 0, photo.id);
  res.json(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(photo.id)));
});

// Batch delete -- distinct route from /photos/:photoId below (no id
// segment), so removing several photos at once doesn't need one request
// (and one client-side list refresh) per photo.
adminGalleriesRouter.delete('/galleries/:id/photos', (req, res) => {
  const ids = Array.isArray(req.body?.photoIds) ? req.body.photoIds.filter((id) => typeof id === 'string') : [];
  if (ids.length === 0) return res.status(400).json({ error: 'missing_photo_ids' });
  const placeholders = ids.map(() => '?').join(',');
  const photos = db
    .prepare(`SELECT * FROM gallery_photos WHERE gallery_id = ? AND id IN (${placeholders})`)
    .all(req.params.id, ...ids);
  db.prepare(`DELETE FROM gallery_photos WHERE gallery_id = ? AND id IN (${placeholders})`).run(req.params.id, ...ids);
  // Same local-file cleanup as the single-photo delete below.
  photos.forEach((photo) => {
    deleteMediaFileIfLocal(photo.preview_url);
    deleteMediaFileIfLocal(photo.original_url);
  });
  res.json({ ok: true, deleted: photos.length });
});

adminGalleriesRouter.delete('/galleries/:id/photos/:photoId', (req, res) => {
  const photo = db
    .prepare('SELECT * FROM gallery_photos WHERE id = ? AND gallery_id = ?')
    .get(req.params.photoId, req.params.id);
  const result = db
    .prepare('DELETE FROM gallery_photos WHERE id = ? AND gallery_id = ?')
    .run(req.params.photoId, req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'not_found' });
  // Locally-uploaded files (preview/original often point at the same file)
  // are cleaned up too, so removing a photo doesn't leave an orphan on disk.
  // Drive-sourced URLs are left untouched — we don't own that file.
  if (photo) {
    deleteMediaFileIfLocal(photo.preview_url);
    deleteMediaFileIfLocal(photo.original_url);
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Linked Google Drive folders (server/lib/driveSync.js) -- a gallery can
// mirror several at once, each individually re-synced or unlinked. Also
// kept in sync automatically in the background (server/lib/driveAutoSync.js).
// ---------------------------------------------------------------------------

adminGalleriesRouter.get('/galleries/:id/drive-folders', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM gallery_drive_folders WHERE gallery_id = ? ORDER BY created_at')
    .all(req.params.id);
  res.json(rows.map(mapGalleryDriveFolder));
});

adminGalleriesRouter.post('/galleries/:id/drive-folders', async (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  const { folder_id, folder_name = '' } = req.body ?? {};
  if (!folder_id) return res.status(400).json({ error: 'missing_folder_id' });

  const already = db
    .prepare('SELECT 1 FROM gallery_drive_folders WHERE gallery_id = ? AND folder_id = ?')
    .get(req.params.id, folder_id);
  if (already) return res.status(409).json({ error: 'Dieser Ordner ist bereits verknüpft.' });

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO gallery_drive_folders (id, gallery_id, folder_id, folder_name, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(id, req.params.id, folder_id, folder_name, new Date().toISOString());
  const folderRef = db.prepare('SELECT * FROM gallery_drive_folders WHERE id = ?').get(id);

  try {
    const result = await syncDriveFolder(folderRef);
    res.status(201).json({
      folder: mapGalleryDriveFolder(db.prepare('SELECT * FROM gallery_drive_folders WHERE id = ?').get(id)),
      ...result,
    });
  } catch (err) {
    // The folder link itself is created even if this first sync attempt
    // fails (e.g. a transient Drive error) -- the background auto-sync
    // will pick it up and retry on its own schedule.
    res.status(201).json({ folder: mapGalleryDriveFolder(folderRef), inserted: 0, removed: 0, error: err.message });
  }
});

adminGalleriesRouter.post('/galleries/:id/drive-folders/:folderRefId/sync', async (req, res) => {
  const folderRef = db
    .prepare('SELECT * FROM gallery_drive_folders WHERE id = ? AND gallery_id = ?')
    .get(req.params.folderRefId, req.params.id);
  if (!folderRef) return res.status(404).json({ error: 'not_found' });
  try {
    const result = await syncDriveFolder(folderRef);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Unlinking a folder also removes the photos it mirrored in -- "abmelden"
// means this source and its content are gone from the gallery, not just
// that future syncing stops.
adminGalleriesRouter.delete('/galleries/:id/drive-folders/:folderRefId', (req, res) => {
  const folderRef = db
    .prepare('SELECT * FROM gallery_drive_folders WHERE id = ? AND gallery_id = ?')
    .get(req.params.folderRefId, req.params.id);
  if (!folderRef) return res.status(404).json({ error: 'not_found' });
  const result = db.prepare('DELETE FROM gallery_photos WHERE drive_folder_ref_id = ?').run(folderRef.id);
  db.prepare('DELETE FROM gallery_drive_folders WHERE id = ?').run(folderRef.id);
  res.json({ ok: true, removedPhotos: result.changes });
});

export { getGalleryRow, isProtected, listPhotos };
