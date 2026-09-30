import express from 'express';
import { db } from '../db.js';
import { requireAdmin, isAdminRequest } from '../auth.js';
import { logActivity } from '../lib/activity.js';
import { mapActivity } from '../lib/serialize.js';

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
  const { gallery_id = null, gallery_name = '', detail = '', visitor_name = '' } = req.body ?? {};
  if (gallery_id) {
    const gallery = db.prepare('SELECT id FROM galleries WHERE id = ? AND published = 1').get(gallery_id);
    if (!gallery) return res.status(404).json({ error: 'not_found' });
  }
  logActivity('download', { galleryId: gallery_id || null, galleryName: gallery_name, detail, visitorName: visitor_name });
  res.status(201).json({ ok: true });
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
