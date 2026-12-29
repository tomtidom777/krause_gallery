import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { env } from './env.js';
import { authRouter } from './routes/auth.js';
import { adminGalleriesRouter, publicGalleriesRouter } from './routes/galleries.js';
import { adminPortfolioRouter, publicPortfolioRouter } from './routes/portfolio.js';
import { adminSettingsRouter, publicSettingsRouter } from './routes/settings.js';
import { adminDriveRouter, publicDriveRouter } from './routes/drive.js';
import { adminUploadsRouter } from './routes/uploads.js';
import { adminActivityRouter, publicActivityRouter } from './routes/activity.js';
import { publicDownloadProxyRouter } from './routes/downloadProxy.js';
import { renderIndexHtml, siteMeta, galleryMeta } from './lib/pageMeta.js';
import { getGalleryRow, publicUnavailableReason } from './routes/galleries.js';
import { mapGallery } from './lib/serialize.js';
import { db } from './db.js';

export const app = express();

app.disable('x-powered-by');

// Behind a reverse proxy (nginx, Caddy, Traefik, a Cloudflare tunnel, ...)
// the real visitor IP arrives in X-Forwarded-For. Needed so the password
// brute-force limiter (server/lib/rateLimit.js) counts per visitor rather
// than lumping everyone together under the proxy's own IP. Only trusted
// from private/local hops by default (Docker networks, a proxy on the same
// host, Tailscale's 100.64.0.0/10) so a visitor can't spoof their IP by
// sending the header themselves; override with TRUST_PROXY if needed
// (any value Express accepts, e.g. "1" for exactly one proxy hop).
function parseTrustProxy(value) {
  if (!value) return 'loopback, linklocal, uniquelocal, 100.64.0.0/10';
  if (value === 'true' || value === 'false') return value === 'true';
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

// Basic security headers. No Content-Security-Policy on purpose: the admin's
// Google Picker loads scripts/iframes from several Google origins, and a CSP
// strict enough to matter would need constant upkeep against those.
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  });
  next();
});
app.use(express.json());
app.use(cookieParser());

app.use('/api/admin', authRouter);
app.use('/api', publicGalleriesRouter);
app.use('/api/admin', adminGalleriesRouter);
app.use('/api', publicPortfolioRouter);
app.use('/api/admin', adminPortfolioRouter);
app.use('/api', publicSettingsRouter);
app.use('/api/admin', adminSettingsRouter);
app.use('/api', publicDriveRouter);
app.use('/api/admin', adminDriveRouter);
app.use('/api/admin', adminUploadsRouter);
app.use('/api', publicActivityRouter);
app.use('/api/admin', adminActivityRouter);
app.use('/api', publicDownloadProxyRouter);

// Uploaded cover images (multer, server/routes/uploads.js) — publicly
// readable, same as any other gallery cover image URL.
// File names are random UUIDs that never change content, so browsers may
// keep them for a long time (repeat visits load videos/photos from cache).
app.use('/uploads', express.static(env.uploadsDir, { maxAge: '30d', immutable: true }));

// Locally-uploaded gallery photos/videos (server/lib/media.js) — publicly
// readable; access relies on the same unguessable-URL model as the Drive
// image proxy (the gallery API gates which URLs a visitor ever learns).
app.use('/media', express.static(env.mediaDir, { maxAge: '30d', immutable: true }));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Interner Serverfehler.' });
});

// Serve the built frontend (npm run build -> dist/) in production / docker.
// index.html itself is always rendered through renderIndexHtml() (never
// served as the raw static file) so it carries link-preview/SEO meta tags
// (server/lib/pageMeta.js).
if (fs.existsSync(path.join(env.distDir, 'index.html'))) {
  app.use(express.static(env.distDir, { index: false }));

  // Gallery share links: /g/<token> -> same app, but with that gallery's
  // own title/description/cover as the link preview. main.tsx rewrites the
  // URL to /#gallery/<token> client-side.
  app.get('/g/:token', (req, res) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    const link = db.prepare('SELECT gallery_id FROM gallery_links WHERE token = ?').get(req.params.token);
    const row = link ? getGalleryRow(link.gallery_id) : null;
    const meta = row && !publicUnavailableReason(row) ? galleryMeta(req, mapGallery(row)) : { ...siteMeta(req), noindex: true };
    res.type('html').send(renderIndexHtml(meta));
  });

  app.get(/^\/(?!api\/|media\/|uploads\/).*/, (req, res) => {
    res.type('html').send(renderIndexHtml(siteMeta(req)));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .send('KRAUSE Gallery API läuft. Kein gebautes Frontend gefunden — führe "npm run build" aus, oder starte "npm run dev" für die lokale Entwicklung.');
  });
}

export default app;
