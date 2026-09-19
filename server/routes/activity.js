import express from 'express';
import { db } from '../db.js';
import { requireAdmin } from '../auth.js';
import { logActivity } from '../lib/activity.js';
import { mapActivity } from '../lib/serialize.js';

export const publicActivityRouter = express.Router();

// Fired by the frontend when a visitor actually clicks a download button
// (single photo, a gallery ZIP, or the favorites bulk download) -- never on
// every image request, which would just be normal page rendering rather
// than a deliberate download action.
publicActivityRouter.post('/activity/downloads', (req, res) => {
  const { gallery_id = null, gallery_name = '', detail = '' } = req.body ?? {};
  if (gallery_id) {
    const gallery = db.prepare('SELECT id FROM galleries WHERE id = ? AND published = 1').get(gallery_id);
    if (!gallery) return res.status(404).json({ error: 'not_found' });
  }
  logActivity('download', { galleryId: gallery_id || null, galleryName: gallery_name, detail });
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
