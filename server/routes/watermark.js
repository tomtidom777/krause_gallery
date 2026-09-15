import express from 'express';
import { db } from '../db.js';
import { getWatermarkedImage } from '../lib/watermark.js';

export const publicWatermarkRouter = express.Router();

// Public, unauthenticated by design — same access model as the local media
// files and the Drive image proxy it wraps (unguessable photo IDs).
publicWatermarkRouter.get('/watermark/photo/:photoId', async (req, res) => {
  const photo = db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(req.params.photoId);
  if (!photo) return res.status(404).send('Foto nicht gefunden.');

  const gallery = db.prepare('SELECT watermark_enabled FROM galleries WHERE id = ?').get(photo.gallery_id);
  const variant = req.query.variant === 'original' ? 'original' : 'preview';
  const sourceUrl = variant === 'original' ? photo.original_url : photo.preview_url;

  if (!gallery?.watermark_enabled || photo.media_type === 'video' || !sourceUrl) {
    return res.redirect(302, sourceUrl || photo.original_url);
  }

  try {
    const buffer = await getWatermarkedImage(photo.id, variant, sourceUrl);
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(buffer);
  } catch (err) {
    console.error('Wasserzeichen fehlgeschlagen:', err);
    res.redirect(302, sourceUrl);
  }
});
