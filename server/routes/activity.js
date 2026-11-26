import express from 'express';
import { db } from '../db.js';
import { requireAdmin, isAdminRequest } from '../auth.js';
import { logActivity } from '../lib/activity.js';
import { mapActivity } from '../lib/serialize.js';
import { clientKey, createFailureLimiter, tooManyAttempts } from '../lib/rateLimit.js';
import { getGalleryRow, publicUnavailableReason } from './galleries.js';

export const publicActivityRouter = express.Router();

// Fired by the frontend when a visitor actually clicks a download button
// (single photo, a gallery ZIP, or the favorites bulk download) -- never on
// every image request, which would just be normal page rendering rather
// than a deliberate download action. Skipped entirely while logged in as
// admin (same browser, same session cookie sent with this request) -- the
// activity feed is meant to show what *other* people are doing, so the
// admin's own browsing/testing/downloading shouldn't show up as if a
// visitor did it.
publicActivityRouter.post('/activity/downloads', (req, res) => {
  if (isAdminRequest(req)) return res.status(201).json({ ok: true });
  const { gallery_id = null, gallery_name = '', detail = '' } = req.body ?? {};
  if (gallery_id) {
    const gallery = db.prepare('SELECT id FROM galleries WHERE id = ? AND published = 1').get(gallery_id);
    if (!gallery) return res.status(404).json({ error: 'not_found' });
  }
  logActivity('download', { galleryId: gallery_id || null, galleryName: gallery_name, detail });
  res.status(201).json({ ok: true });
});

// "Auswahl an Fotograf senden" (FavoritesView.tsx): a visitor sends their
// favorited photos back, e.g. to pick shots for editing or prints. One
// activity entry per gallery, detail = JSON { name, message, photos[] }.
// Name/message are voluntary free text typed by the visitor themselves; the
// photo titles are looked up server-side from the ids (never trusted from
// the client). Throttled per IP (10 sends/hour) against spam.
const favoritesLimiter = createFailureLimiter({ maxFailures: 10, windowMs: 60 * 60 * 1000 });
const MAX_FAVORITES_DETAIL = 8000;

publicActivityRouter.post('/activity/favorites', (req, res) => {
  const key = clientKey(req);
  const wait = favoritesLimiter.blockedFor(key);
  if (wait > 0) return tooManyAttempts(res, wait);

  const name = String(req.body?.name ?? '').trim().slice(0, 100);
  const message = String(req.body?.message ?? '').trim().slice(0, 1000);
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 50) : [];

  let sentGalleries = 0;
  let sentPhotos = 0;
  for (const item of items) {
    const gallery = getGalleryRow(String(item?.gallery_id ?? ''));
    if (publicUnavailableReason(gallery)) continue;
    const ids = (Array.isArray(item?.photo_ids) ? item.photo_ids : []).filter((id) => typeof id === 'string').slice(0, 500);
    if (ids.length === 0) continue;
    const placeholders = ids.map(() => '?').join(',');
    const photos = db
      .prepare(`SELECT id, title FROM gallery_photos WHERE gallery_id = ? AND id IN (${placeholders}) ORDER BY sort_order ASC`)
      .all(gallery.id, ...ids);
    if (photos.length === 0) continue;
    logActivity('favorites', {
      galleryId: gallery.id,
      galleryName: gallery.name,
      detail: JSON.stringify({ name, message, photos: photos.map((p) => p.title || p.id.slice(0, 8)) }),
      maxDetailLen: MAX_FAVORITES_DETAIL,
    });
    sentGalleries++;
    sentPhotos += photos.length;
  }
  if (sentPhotos === 0) return res.status(400).json({ error: 'Keine gültigen Favoriten gefunden.' });
  favoritesLimiter.fail(key); // counts every send, not just failures
  res.status(201).json({ ok: true, galleries: sentGalleries, photos: sentPhotos });
});

export const adminActivityRouter = express.Router();
adminActivityRouter.use(requireAdmin);

adminActivityRouter.get('/activity', (_req, res) => {
  const rows = db.prepare('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 200').all();
  res.json(rows.map(mapActivity));
});

adminActivityRouter.delete('/activity', (_req, res) => {
  db.prepare('DELETE FROM activity_log').run();
  res.json({ ok: true });
});
