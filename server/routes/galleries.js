import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { db } from '../db.js';
import { env } from '../env.js';
import { requireAdmin, timingSafeEqual } from '../auth.js';
import { mapGallery, mapPhoto, mapGalleryDriveFolder, mapGallerySection } from '../lib/serialize.js';
import {
  ensureGalleryMediaFolder,
  deleteMediaFileIfLocal,
  deleteGalleryMediaFolder,
  generatePreviewsInBackground,
} from '../lib/media.js';
import { syncDriveFolder } from '../lib/driveSync.js';
import { sortGalleryByCaptureTime } from '../lib/captureTime.js';
import { logActivity } from '../lib/activity.js';
import { clientKey, tooManyAttempts, unlockLimiter } from '../lib/rateLimit.js';

// first_photo_url backs mapGallery()'s display_cover_url fallback (used
// when auto_cover_banner is turned off and no explicit cover_url is set).
const GALLERY_SELECT = `
  SELECT g.*,
    (SELECT COUNT(*) FROM gallery_photos p WHERE p.gallery_id = g.id) AS photo_count,
    EXISTS(SELECT 1 FROM gallery_secrets s WHERE s.gallery_id = g.id) AS is_protected,
    (SELECT token FROM gallery_links l WHERE l.gallery_id = g.id) AS share_token,
    (SELECT preview_url FROM gallery_photos p WHERE p.gallery_id = g.id AND (p.media_type = 'photo' OR p.preview_url NOT IN (p.original_url, COALESCE(p.video_url, ''))) ORDER BY p.sort_order ASC LIMIT 1) AS first_photo_url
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
    (SELECT preview_url FROM gallery_photos p WHERE p.gallery_id = g.id AND (p.media_type = 'photo' OR p.preview_url NOT IN (p.original_url, COALESCE(p.video_url, ''))) ORDER BY p.sort_order ASC LIMIT 1) AS first_photo_url
  FROM galleries g
`;

// Manual order (admin drag & drop), ties broken by event date like before.
const GALLERY_ORDER = 'g.sort_order ASC, g.date DESC, g.created_at DESC';

// Calendar date (YYYY-MM-DD) in the site's own timezone -- expires_at is a
// plain date picked in the admin ("gültig bis"), meant inclusively: a gallery
// with expires_at = 2026-12-31 is still reachable all of Dec 31st, German time.
export function todayInSiteTimezone() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.SITE_TIMEZONE || 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isExpired(row) {
  return !!row?.expires_at && row.expires_at < todayInSiteTimezone();
}

// A gallery a visitor may see at all: published and not past its expiry date.
// Returns the reason it's unavailable, or null if it's fine.
export function publicUnavailableReason(row) {
  if (!row || !row.published) return 'not_found';
  if (isExpired(row)) return 'expired';
  return null;
}

function sendUnavailable(res, reason) {
  return res.status(reason === 'expired' ? 410 : 404).json({ error: reason });
}

// Editor settings of a cropped cover (CoverCropEditor.tsx), stored as JSON.
// Only known keys with finite numbers/booleans are kept; anything else
// clears it.
const CROP_KEYS = ['cx', 'cy', 'zoom', 'rotation', 'flipX', 'brightness', 'contrast', 'saturation'];
function normalizeCrop(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  for (const key of CROP_KEYS) {
    const v = value[key];
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[key] = v;
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

function normalizeExpiry(value) {
  if (value === null || value === undefined || value === '') return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : undefined;
}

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

function listSections(galleryId) {
  return db
    .prepare('SELECT * FROM gallery_sections WHERE gallery_id = ? ORDER BY sort_order ASC, created_at ASC')
    .all(galleryId)
    .map(mapGallerySection);
}

/**
 * Validates a section_id from a request body against the gallery's own
 * folders. Returns { value } (a section id, or null for "no folder"), or
 * { error } if it names a folder of a different/nonexistent gallery.
 * `undefined` input means "not specified" and yields { value: undefined }.
 */
function resolveSectionId(galleryId, raw) {
  if (raw === undefined) return { value: undefined };
  if (raw === null || raw === '') return { value: null };
  if (typeof raw !== 'string') return { error: 'invalid_section_id' };
  const row = db.prepare('SELECT 1 FROM gallery_sections WHERE id = ? AND gallery_id = ?').get(raw, galleryId);
  return row ? { value: raw } : { error: 'invalid_section_id' };
}

// ---------------------------------------------------------------------------
// Public routes
// ---------------------------------------------------------------------------

export const publicGalleriesRouter = express.Router();

publicGalleriesRouter.get('/galleries', (_req, res) => {
  // Unlisted galleries are still reachable (via their share link, or the
  // admin), they're just excluded from this public overview.
  const rows = db
    .prepare(`${GALLERY_SELECT} WHERE g.published = 1 AND g.unlisted = 0 ORDER BY ${GALLERY_ORDER}`)
    .all()
    .filter((row) => !isExpired(row));
  res.json(rows.map(mapGallery));
});

publicGalleriesRouter.get('/galleries/:id/photos', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  const unavailable = publicUnavailableReason(gallery);
  if (unavailable) return sendUnavailable(res, unavailable);
  if (gallery.is_protected) {
    return res.status(401).json({ error: 'password_required' });
  }
  res.json(listPhotos(gallery.id));
});

// Optional folders ("Ordner") of a gallery. Same access rules as the photos
// themselves: a protected gallery's folders only come with the unlock
// response below, never from here.
publicGalleriesRouter.get('/galleries/:id/sections', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  const unavailable = publicUnavailableReason(gallery);
  if (unavailable) return sendUnavailable(res, unavailable);
  if (gallery.is_protected) {
    return res.status(401).json({ error: 'password_required' });
  }
  res.json(listSections(gallery.id));
});

publicGalleriesRouter.post('/galleries/:id/unlock', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  const unavailable = publicUnavailableReason(gallery);
  if (unavailable) return sendUnavailable(res, unavailable);
  const secret = db
    .prepare('SELECT password_hash FROM gallery_secrets WHERE gallery_id = ?')
    .get(gallery.id);
  if (!secret) {
    // Not protected — behave like a normal fetch.
    return res.json({ photos: listPhotos(gallery.id), sections: listSections(gallery.id) });
  }
  const limiterKey = clientKey(req);
  const wait = unlockLimiter.blockedFor(limiterKey);
  if (wait > 0) return tooManyAttempts(res, wait);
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
    unlockLimiter.fail(limiterKey);
    return res.status(401).json({ error: 'invalid_password' });
  }
  // Logged whenever the gallery's own real password was used to unlock it
  // -- including by the admin, logged in or not: typing the actual
  // client-facing password is a real unlock, worth seeing in the feed (e.g.
  // to confirm a password you just set/shared actually works). Only the
  // admin-master-password shortcut above is excluded, since that's never
  // meant to represent a real visitor interaction.
  unlockLimiter.succeed(limiterKey);
  if (!matchesAdminPassword) {
    logActivity('gallery_unlock', { galleryId: gallery.id, galleryName: gallery.name });
  }
  res.json({ photos: listPhotos(gallery.id), sections: listSections(gallery.id) });
});

publicGalleriesRouter.get('/gallery-links/:token', (req, res) => {
  const link = db.prepare('SELECT gallery_id FROM gallery_links WHERE token = ?').get(req.params.token);
  if (!link) return res.status(404).json({ error: 'not_found' });
  const gallery = getGalleryRow(link.gallery_id);
  const unavailable = publicUnavailableReason(gallery);
  if (unavailable) return sendUnavailable(res, unavailable);
  res.json(mapGallery(gallery));
});

// ---------------------------------------------------------------------------
// Admin routes
// ---------------------------------------------------------------------------

export const adminGalleriesRouter = express.Router();
adminGalleriesRouter.use(requireAdmin);

adminGalleriesRouter.get('/galleries', (_req, res) => {
  const rows = db.prepare(`${ADMIN_GALLERY_SELECT} ORDER BY ${GALLERY_ORDER}`).all();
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
    expires_at = null,
    cover_source_url = '',
    cover_crop = null,
  } = req.body ?? {};
  if (!name || !date) return res.status(400).json({ error: 'name und date sind erforderlich.' });
  const expiry = normalizeExpiry(expires_at);
  if (expiry === undefined) return res.status(400).json({ error: 'Ungültiges Ablaufdatum.' });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  // A new gallery goes to the very front of the list.
  const { first } = db.prepare('SELECT COALESCE(MIN(sort_order), 1) AS first FROM galleries').get();
  db.prepare(
    `INSERT INTO galleries (id, name, date, venue, description, cover_url, cover_source_url, cover_crop, published, unlisted, drive_folder_id, auto_cover_banner, expires_at, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    name,
    date,
    venue,
    description,
    cover_url,
    cover_url ? String(cover_source_url || '') : '',
    cover_url ? normalizeCrop(cover_crop) : null,
    published ? 1 : 0,
    unlisted ? 1 : 0,
    drive_folder_id || null,
    auto_cover_banner ? 1 : 0,
    expiry,
    first - 1,
    now,
    now,
  );
  res.status(201).json(mapGallery(getGalleryRow(id)));
});

// Gallery order (admin drag & drop / "sortieren nach ..."): the full list of
// gallery ids in their new order. Registered before /galleries/:id. Unknown
// ids are ignored; galleries missing from the list keep their relative order
// after the given ones.
adminGalleriesRouter.put('/galleries/order', (req, res) => {
  const ids = Array.isArray(req.body?.galleryIds) ? req.body.galleryIds.filter((id) => typeof id === 'string') : [];
  if (ids.length === 0) return res.status(400).json({ error: 'missing_gallery_ids' });
  const current = db.prepare(`SELECT g.id FROM galleries g ORDER BY ${GALLERY_ORDER}`).all().map((r) => r.id);
  const known = new Set(current);
  const wanted = [...new Set(ids)].filter((id) => known.has(id));
  const wantedSet = new Set(wanted);
  const finalOrder = [...wanted, ...current.filter((id) => !wantedSet.has(id))];
  const setOrder = db.prepare('UPDATE galleries SET sort_order = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    finalOrder.forEach((id, idx) => setOrder.run(idx + 1, id));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json(db.prepare(`${ADMIN_GALLERY_SELECT} ORDER BY ${GALLERY_ORDER}`).all().map(mapGallery));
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
    expires_at = existing.expires_at,
  } = req.body ?? {};
  const expiry = normalizeExpiry(expires_at);
  if (expiry === undefined) return res.status(400).json({ error: 'Ungültiges Ablaufdatum.' });
  // Crop info follows the cover: taken from the request when sent, kept when
  // not sent and the cover is unchanged, cleared otherwise / without a cover.
  const body = req.body ?? {};
  const coverUnchanged = cover_url === existing.cover_url;
  const sourceUrl = !cover_url
    ? ''
    : 'cover_source_url' in body
      ? String(body.cover_source_url || '')
      : coverUnchanged
        ? existing.cover_source_url ?? ''
        : '';
  const crop = !cover_url
    ? null
    : 'cover_crop' in body
      ? normalizeCrop(body.cover_crop)
      : coverUnchanged
        ? existing.cover_crop ?? null
        : null;
  db.prepare(
    `UPDATE galleries SET name = ?, date = ?, venue = ?, description = ?, cover_url = ?, cover_source_url = ?, cover_crop = ?, published = ?, unlisted = ?, drive_folder_id = ?, auto_cover_banner = ?, expires_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    name,
    date,
    venue,
    description,
    cover_url,
    sourceUrl,
    crop,
    published ? 1 : 0,
    unlisted ? 1 : 0,
    drive_folder_id || null,
    auto_cover_banner ? 1 : 0,
    expiry,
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
  // Audio (MP3 & co.) -- stored as media_type 'audio', with the file in
  // original_url/video_url and preview_url pointing at the file itself
  // until a cover image is set (the public site then shows a generated
  // "MP3 display" cover, src/components/AudioCover.tsx).
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/ogg': '.ogg',
};
// Browsers sometimes send audio with an empty/generic type, so audio is
// also recognised by extension.
const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg']);
const isAudioUpload = (file) =>
  file.mimetype.startsWith('audio/') || AUDIO_EXTENSIONS.has(path.extname(file.originalname).toLowerCase());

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
    if (!MEDIA_MIME_EXT[file.mimetype] && !isAudioUpload(file)) {
      cb(new Error(`Dateityp ${file.mimetype} wird nicht unterstützt (JPG, PNG, WEBP, GIF, MP4, MOV, WEBM, MP3, M4A, WAV, OGG).`));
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
  // `posters`: optional JPEG frames the admin's browser grabbed from each
  // uploaded video (src/lib/videoPoster.ts), named "poster-<i>.jpg" where i
  // is that video's index within `files` -- used as the video's preview_url
  // so the gallery grid shows a real still instead of a black box.
  mediaUpload.fields([
    { name: 'files', maxCount: 300 },
    { name: 'posters', maxCount: 300 },
  ])(req, res, async (err) => {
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
    const files = req.files?.files ?? [];
    const posters = new Map((req.files?.posters ?? []).map((f) => [f.originalname, f]));
    // Optional target folder ("Ordner") inside the gallery, as a form field.
    const section = resolveSectionId(gallery.id, req.body?.section_id);
    if (files.length === 0 || section.error) {
      [...files, ...posters.values()].forEach((f) => deleteMediaFileIfLocal(`/media/${gallery?.media_folder}/${f.filename}`));
      return res.status(400).json({ error: section.error ? 'Unbekannter Ordner.' : 'Keine Dateien erhalten.' });
    }

    try {
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM gallery_photos WHERE gallery_id = ?')
        .get(gallery.id);
      const insertStmt = db.prepare(
        `INSERT INTO gallery_photos (id, gallery_id, title, preview_url, original_url, sort_order, media_type, video_url, section_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        const isAudio = !isVideo && isAudioUpload(file);
        const url = `/media/${gallery.media_folder}/${file.filename}`;
        const poster = isVideo ? posters.get(`poster-${idx}.jpg`) : undefined;
        if (poster) posters.delete(`poster-${idx}.jpg`);
        const previewUrl = poster ? `/media/${gallery.media_folder}/${poster.filename}` : url;
        const id = crypto.randomUUID();
        insertStmt.run(
          id,
          gallery.id,
          file.originalname.replace(/\.[^/.]+$/, ''),
          previewUrl,
          url,
          maxOrderRow.max_order + idx + 1,
          isVideo ? 'video' : isAudio ? 'audio' : 'photo',
          isVideo || isAudio ? url : null,
          section.value ?? null,
          now,
        );
        if (!isVideo && !isAudio) previewJobs.push({ id, filePath: file.path });
        photos.push(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(id)));
      }

      // Any poster that didn't match a video (shouldn't happen) is an orphan.
      posters.forEach((f) => deleteMediaFileIfLocal(`/media/${gallery.media_folder}/${f.filename}`));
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
  const section = resolveSectionId(gallery.id, req.body?.section_id);
  if (section.error) return res.status(400).json({ error: section.error });
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM gallery_photos WHERE gallery_id = ?')
    .get(gallery.id);
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO gallery_photos (id, gallery_id, title, preview_url, original_url, sort_order, media_type, video_url, watermark_enabled, section_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    gallery.id,
    title,
    preview_url,
    original_url,
    Number.isFinite(sort_order) ? sort_order : maxOrderRow.max_order + 1,
    media_type,
    media_type === 'video' || media_type === 'audio' ? video_url || original_url : null,
    watermark_enabled ? 1 : 0,
    section.value ?? null,
    new Date().toISOString(),
  );
  res.status(201).json(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(id)));
});

// Bulk reorder: the full list of this gallery's photo ids in their new
// order (drag & drop in AdminPhotos.tsx) -- one request instead of one
// update per moved photo. Ids not belonging to this gallery are ignored;
// photos missing from the list keep their relative order after the rest.
adminGalleriesRouter.put('/galleries/:id/photos/order', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  const ids = Array.isArray(req.body?.photoIds) ? req.body.photoIds.filter((id) => typeof id === 'string') : [];
  if (ids.length === 0) return res.status(400).json({ error: 'missing_photo_ids' });
  const current = db
    .prepare('SELECT id FROM gallery_photos WHERE gallery_id = ? ORDER BY sort_order ASC')
    .all(gallery.id)
    .map((r) => r.id);
  const known = new Set(current);
  const wanted = [...new Set(ids)].filter((id) => known.has(id));
  const wantedSet = new Set(wanted);
  const finalOrder = [...wanted, ...current.filter((id) => !wantedSet.has(id))];
  const setOrder = db.prepare('UPDATE gallery_photos SET sort_order = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    finalOrder.forEach((id, idx) => setOrder.run(idx + 1, id));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json({ ok: true, photos: listPhotos(gallery.id) });
});

// "Nach Aufnahmezeit sortieren" (server/lib/captureTime.js).
adminGalleriesRouter.post('/galleries/:id/photos/sort-by-capture-time', async (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  try {
    const result = await sortGalleryByCaptureTime(gallery.id);
    res.json({ ...result, photos: listPhotos(gallery.id) });
  } catch (err) {
    console.error('Sortieren nach Aufnahmezeit fehlgeschlagen:', err);
    res.status(500).json({ error: 'Sortieren fehlgeschlagen.' });
  }
});

// Sets a video's poster/preview image from a JPEG frame the admin's browser
// grabbed from the video (src/lib/videoPoster.ts) -- for videos uploaded
// before posters were generated automatically, or added via Drive/URL.
adminGalleriesRouter.post('/galleries/:id/photos/:photoId/poster', (req, res) => {
  const photo = db
    .prepare('SELECT * FROM gallery_photos WHERE id = ? AND gallery_id = ?')
    .get(req.params.photoId, req.params.id);
  if (!photo) return res.status(404).json({ error: 'not_found' });
  mediaUpload.single('poster')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload fehlgeschlagen.' });
    if (!req.file || !req.file.mimetype.startsWith('image/')) {
      return res.status(400).json({ error: 'Kein Bild erhalten.' });
    }
    const gallery = getGalleryRow(req.params.id);
    const posterUrl = `/media/${gallery.media_folder}/${req.file.filename}`;
    db.prepare('UPDATE gallery_photos SET preview_url = ? WHERE id = ?').run(posterUrl, photo.id);
    // Drop a previous generated poster (but never the video file itself).
    if (photo.preview_url !== photo.original_url && photo.preview_url !== photo.video_url) {
      deleteMediaFileIfLocal(photo.preview_url);
    }
    res.json(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(photo.id)));
  });
});

// Removes a video's/audio file's own cover again: the video then shows an
// early frame, an audio entry the generated "MP3 display" cover.
adminGalleriesRouter.delete('/galleries/:id/photos/:photoId/poster', (req, res) => {
  const photo = db
    .prepare('SELECT * FROM gallery_photos WHERE id = ? AND gallery_id = ?')
    .get(req.params.photoId, req.params.id);
  if (!photo) return res.status(404).json({ error: 'not_found' });
  if (photo.media_type === 'photo') return res.status(400).json({ error: 'Nur für Videos und Audio.' });
  const mediaUrl = photo.video_url || photo.original_url;
  if (photo.preview_url !== mediaUrl && photo.preview_url !== photo.original_url) {
    deleteMediaFileIfLocal(photo.preview_url);
  }
  db.prepare('UPDATE gallery_photos SET preview_url = ? WHERE id = ?').run(mediaUrl, photo.id);
  res.json(mapPhoto(db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(photo.id)));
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

// Bulk "In Ordner verschieben": { photoIds, section_id } (null = aus allen
// Ordnern nehmen). Registered before /photos/:photoId so "section" isn't
// taken for a photo id.
adminGalleriesRouter.put('/galleries/:id/photos/section', (req, res) => {
  const gallery = getGalleryRow(req.params.id);
  if (!gallery) return res.status(404).json({ error: 'not_found' });
  const ids = Array.isArray(req.body?.photoIds) ? req.body.photoIds.filter((id) => typeof id === 'string') : [];
  if (ids.length === 0) return res.status(400).json({ error: 'missing_photo_ids' });
  const section = resolveSectionId(gallery.id, req.body?.section_id ?? null);
  if (section.error) return res.status(400).json({ error: section.error });
  const placeholders = ids.map(() => '?').join(',');
  const result = db
    .prepare(`UPDATE gallery_photos SET section_id = ? WHERE gallery_id = ? AND id IN (${placeholders})`)
    .run(section.value, gallery.id, ...ids);
  res.json({ ok: true, updated: result.changes, photos: listPhotos(gallery.id) });
});

// ---------------------------------------------------------------------------
// Optional folders ("Ordner") inside a gallery. Entirely optional: a gallery
// without any just shows one flat grid as before.
// ---------------------------------------------------------------------------

adminGalleriesRouter.get('/galleries/:id/sections', (req, res) => {
  if (!getGalleryRow(req.params.id)) return res.status(404).json({ error: 'not_found' });
  res.json(listSections(req.params.id));
});

adminGalleriesRouter.post('/galleries/:id/sections', (req, res) => {
  if (!getGalleryRow(req.params.id)) return res.status(404).json({ error: 'not_found' });
  const name = String(req.body?.name ?? '').trim().slice(0, 100);
  if (!name) return res.status(400).json({ error: 'Bitte einen Ordnernamen angeben.' });
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM gallery_sections WHERE gallery_id = ?')
    .get(req.params.id);
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO gallery_sections (id, gallery_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    req.params.id,
    name,
    maxRow.m + 1,
    new Date().toISOString(),
  );
  res.status(201).json(mapGallerySection(db.prepare('SELECT * FROM gallery_sections WHERE id = ?').get(id)));
});

// Reorder folders: { sectionIds } in the new order.
adminGalleriesRouter.put('/galleries/:id/sections/order', (req, res) => {
  if (!getGalleryRow(req.params.id)) return res.status(404).json({ error: 'not_found' });
  const ids = Array.isArray(req.body?.sectionIds) ? req.body.sectionIds.filter((id) => typeof id === 'string') : [];
  const setOrder = db.prepare('UPDATE gallery_sections SET sort_order = ? WHERE id = ? AND gallery_id = ?');
  ids.forEach((id, idx) => setOrder.run(idx + 1, id, req.params.id));
  res.json(listSections(req.params.id));
});

adminGalleriesRouter.put('/galleries/:id/sections/:sectionId', (req, res) => {
  const row = db
    .prepare('SELECT * FROM gallery_sections WHERE id = ? AND gallery_id = ?')
    .get(req.params.sectionId, req.params.id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  const name = String(req.body?.name ?? row.name).trim().slice(0, 100);
  if (!name) return res.status(400).json({ error: 'Bitte einen Ordnernamen angeben.' });
  db.prepare('UPDATE gallery_sections SET name = ? WHERE id = ?').run(name, row.id);
  res.json(mapGallerySection(db.prepare('SELECT * FROM gallery_sections WHERE id = ?').get(row.id)));
});

// Deleting a folder never deletes photos -- they just go back to "kein
// Ordner" (and linked Drive folders targeting it fall back the same way).
adminGalleriesRouter.delete('/galleries/:id/sections/:sectionId', (req, res) => {
  const row = db
    .prepare('SELECT * FROM gallery_sections WHERE id = ? AND gallery_id = ?')
    .get(req.params.sectionId, req.params.id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  db.prepare('UPDATE gallery_photos SET section_id = NULL WHERE section_id = ?').run(row.id);
  db.prepare('UPDATE gallery_drive_folders SET section_id = NULL WHERE section_id = ?').run(row.id);
  db.prepare('DELETE FROM gallery_sections WHERE id = ?').run(row.id);
  res.json({ ok: true });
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
  const section = resolveSectionId(photo.gallery_id, req.body?.section_id);
  if (section.error) return res.status(400).json({ error: section.error });
  const sectionId = section.value === undefined ? photo.section_id : section.value;
  db.prepare(
    `UPDATE gallery_photos SET title = ?, preview_url = ?, original_url = ?, video_url = ?, media_type = ?, sort_order = ?, watermark_enabled = ?, section_id = ?
     WHERE id = ?`,
  ).run(title, preview_url, original_url, video_url, media_type, sort_order, watermark_enabled ? 1 : 0, sectionId, photo.id);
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
  const section = resolveSectionId(gallery.id, req.body?.section_id);
  if (section.error) return res.status(400).json({ error: section.error });

  const already = db
    .prepare('SELECT 1 FROM gallery_drive_folders WHERE gallery_id = ? AND folder_id = ?')
    .get(req.params.id, folder_id);
  if (already) return res.status(409).json({ error: 'Dieser Ordner ist bereits verknüpft.' });

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO gallery_drive_folders (id, gallery_id, folder_id, folder_name, section_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, req.params.id, folder_id, folder_name, section.value ?? null, new Date().toISOString());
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

// Change which gallery folder a linked Drive folder feeds into. Moves the
// photos it already mirrored in along with it, so the Drive folder and its
// gallery folder stay one unit.
adminGalleriesRouter.put('/galleries/:id/drive-folders/:folderRefId', (req, res) => {
  const folderRef = db
    .prepare('SELECT * FROM gallery_drive_folders WHERE id = ? AND gallery_id = ?')
    .get(req.params.folderRefId, req.params.id);
  if (!folderRef) return res.status(404).json({ error: 'not_found' });
  const section = resolveSectionId(folderRef.gallery_id, req.body?.section_id ?? null);
  if (section.error) return res.status(400).json({ error: section.error });
  db.prepare('UPDATE gallery_drive_folders SET section_id = ? WHERE id = ?').run(section.value, folderRef.id);
  db.prepare('UPDATE gallery_photos SET section_id = ? WHERE drive_folder_ref_id = ?').run(section.value, folderRef.id);
  res.json(mapGalleryDriveFolder(db.prepare('SELECT * FROM gallery_drive_folders WHERE id = ?').get(folderRef.id)));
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

export { getGalleryRow, isProtected, listPhotos, listSections };
