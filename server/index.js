import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { env } from './env.js';
import './db.js'; // opens the SQLite database and ensures the schema exists
import { authRouter } from './routes/auth.js';
import { adminGalleriesRouter, publicGalleriesRouter } from './routes/galleries.js';
import { adminPortfolioRouter, publicPortfolioRouter } from './routes/portfolio.js';
import { adminSettingsRouter, publicSettingsRouter } from './routes/settings.js';
import { adminDriveRouter, publicDriveRouter } from './routes/drive.js';
import { adminUploadsRouter } from './routes/uploads.js';
import { adminActivityRouter, publicActivityRouter } from './routes/activity.js';
import { publicDownloadProxyRouter } from './routes/downloadProxy.js';
import { startDriveAutoSync } from './lib/driveAutoSync.js';

const app = express();

app.disable('x-powered-by');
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
app.use('/uploads', express.static(env.uploadsDir));

// Locally-uploaded gallery photos/videos (server/lib/media.js) — publicly
// readable; access relies on the same unguessable-URL model as the Drive
// image proxy (the gallery API gates which URLs a visitor ever learns).
app.use('/media', express.static(env.mediaDir));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Interner Serverfehler.' });
});

// Serve the built frontend (npm run build -> dist/) in production / docker.
if (fs.existsSync(env.distDir)) {
  app.use(express.static(env.distDir));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(env.distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .send('KRAUSE Gallery API läuft. Kein gebautes Frontend gefunden — führe "npm run build" aus, oder starte "npm run dev" für die lokale Entwicklung.');
  });
}

app.listen(env.port, () => {
  console.log(`[krause-gallery] Server läuft auf http://localhost:${env.port}`);
});

startDriveAutoSync();
