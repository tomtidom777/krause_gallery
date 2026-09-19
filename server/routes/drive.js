import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db.js';
import { env } from '../env.js';
import { requireAdmin } from '../auth.js';
import { driveConnected, disconnectDrive, getValidAccessToken, saveTokens } from '../lib/drive.js';
import { readCachedIfExists, writeCached, getCacheStatus, clearCache } from '../lib/driveCache.js';

function requireGoogleConfig(res) {
  if (!env.googleClientId || !env.googleClientSecret) {
    res.status(500).json({ error: 'Google-Drive-Zugangsdaten (GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET) sind nicht konfiguriert.' });
    return false;
  }
  return true;
}

function redirectUriFor(req) {
  const base = env.siteOrigin || `${req.protocol}://${req.get('host')}`;
  return `${base}/api/admin/drive/oauth2callback`;
}

// ---------------------------------------------------------------------------
// Public: image proxy (loaded directly by <img>/<video> tags — no cookies
// required, matches the previous edge function's public "image" endpoint).
// ---------------------------------------------------------------------------

export const publicDriveRouter = express.Router();

publicDriveRouter.get('/drive/image', async (req, res) => {
  const fileId = req.query.file_id;
  const size = req.query.size ?? 'full';
  if (!fileId) return res.status(400).send('Missing file_id');

  // Only full-resolution images (lightbox/download) are cached — thumbnails
  // are small and already served from Drive's own CDN.
  if (size !== 'thumbnail') {
    try {
      const cached = readCachedIfExists(fileId);
      if (cached) {
        res.set('Content-Type', cached.contentType);
        res.set('Cache-Control', 'public, max-age=86400');
        return res.send(cached.buffer);
      }
    } catch {
      /* fall through to live fetch on any cache-read problem */
    }
  }

  const accessToken = await getValidAccessToken();
  if (!accessToken) return res.status(401).send('Drive not connected');

  let imageUrl;
  const fetchHeaders = {};
  if (size === 'thumbnail') {
    imageUrl = `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`;
  } else {
    imageUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
    fetchHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const imgRes = await fetch(imageUrl, { headers: fetchHeaders });
  if (!imgRes.ok) return res.status(imgRes.status).send('Image not found');

  const contentType = imgRes.headers.get('content-type') ?? 'image/jpeg';
  const buf = Buffer.from(await imgRes.arrayBuffer());

  res.set('Content-Type', contentType);
  res.set('Cache-Control', 'public, max-age=86400');
  res.send(buf);

  if (size !== 'thumbnail') {
    try {
      writeCached(fileId, buf, contentType);
    } catch (err) {
      console.error('Drive-Cache: Schreiben fehlgeschlagen:', err);
    }
  }
});

// ---------------------------------------------------------------------------
// Admin: OAuth flow + Drive API proxy
// ---------------------------------------------------------------------------

export const adminDriveRouter = express.Router();
adminDriveRouter.use(requireAdmin);

adminDriveRouter.get('/drive/status', (_req, res) => {
  res.json({ connected: driveConnected() });
});

adminDriveRouter.get('/drive/cache-status', (_req, res) => {
  res.json(getCacheStatus());
});

adminDriveRouter.delete('/drive/cache', (_req, res) => {
  clearCache();
  res.json({ ok: true });
});

// Powers the native Google Picker popup in the browser (src/lib/googleDrivePicker.ts):
// hands the already-authenticated admin a short-lived access token (read-only
// Drive scope, no refresh token — that stays server-side) plus the Picker API
// key. The Picker itself talks directly to Google from the browser; this
// endpoint just lets it reuse the Drive connection already set up here.
adminDriveRouter.get('/drive/picker-config', async (_req, res) => {
  if (!env.googleApiKey) {
    return res.status(500).json({
      error: 'GOOGLE_API_KEY ist nicht konfiguriert (Google Cloud Console -> Anmeldedaten -> API-Schlüssel erstellen).',
    });
  }
  const accessToken = await getValidAccessToken();
  if (!accessToken) return res.status(401).json({ error: 'Google Drive not connected' });
  res.json({ apiKey: env.googleApiKey, accessToken });
});

adminDriveRouter.get('/drive/connect', (req, res) => {
  if (!requireGoogleConfig(res)) return;
  const scope = encodeURIComponent('https://www.googleapis.com/auth/drive.readonly');
  const redirectUri = redirectUriFor(req);
  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${env.googleClientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scope}&access_type=offline&prompt=consent`;
  res.redirect(authUrl);
});

adminDriveRouter.get('/drive/oauth2callback', async (req, res) => {
  if (!requireGoogleConfig(res)) return;
  const code = req.query.code;
  if (!code) return res.status(400).send('Missing code');

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(code),
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      redirect_uri: redirectUriFor(req),
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    return res
      .status(400)
      .set('Content-Type', 'text/html')
      .send(
        `<!DOCTYPE html><html><body style="background:#0a0a0a;color:#fff;font-family:system-ui;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="text-align:center;max-width:500px"><h2 style="font-weight:300;color:#ef4444">Verbindung fehlgeschlagen</h2><p style="color:#888;font-size:14px">${errText}</p></div></body></html>`,
      );
  }

  const tokens = await tokenRes.json();
  saveTokens(tokens);

  res
    .set('Content-Type', 'text/html')
    .send(
      `<!DOCTYPE html><html><body style="background:#0a0a0a;color:#fff;font-family:system-ui;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="text-align:center"><h2 style="font-weight:300">Google Drive verbunden</h2><p style="color:#888">Du kannst dieses Fenster schließen und zum Adminbereich zurückkehren.</p></div></body></html>`,
    );
});

adminDriveRouter.post('/drive/disconnect', (_req, res) => {
  disconnectDrive();
  res.json({ ok: true });
});

// Included on every files.list call: without these, folders/files that live
// in a Shared Drive ("Geteilte Ablage") — rather than the connected
// account's own "My Drive" — silently come back empty, even though the
// folder itself might still show up in another listing. Harmless no-op for
// regular My Drive content.
const SHARED_DRIVE_PARAMS = 'supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives';

async function forwardDriveError(driveRes, res, fallback) {
  const body = await driveRes.text();
  let message = fallback;
  try {
    message = JSON.parse(body)?.error?.message || fallback;
  } catch {
    /* not JSON, keep fallback */
  }
  res.status(driveRes.status).json({ error: message });
}

// Lists the direct subfolders of parent_id (default: Drive root) — a real
// tree the admin navigates one level at a time, rather than every folder
// in the whole account dumped flat (the previous behaviour, which made
// deeply-nested folder structures unusable).
adminDriveRouter.get('/drive/folders', async (req, res) => {
  const accessToken = await getValidAccessToken();
  if (!accessToken) return res.status(401).json({ error: 'Google Drive not connected' });
  const parentId = String(req.query.parent_id || 'root');
  const query = encodeURIComponent(
    `'${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
  );
  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&orderBy=name&pageSize=200&${SHARED_DRIVE_PARAMS}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!driveRes.ok) return forwardDriveError(driveRes, res, 'Ordner konnten nicht geladen werden.');
  const data = await driveRes.json();
  let folders = data.files ?? [];

  // At the root level, also surface any Shared Drives the account belongs
  // to as top-level entries — a Shared Drive's own id doubles as its root
  // folder's id for files.list "parents" purposes, so navigating into one
  // of these works exactly like navigating into a My Drive folder.
  if (parentId === 'root') {
    const drivesRes = await fetch(
      'https://www.googleapis.com/drive/v3/drives?fields=drives(id,name)&pageSize=100',
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (drivesRes.ok) {
      const drivesData = await drivesRes.json();
      folders = [...folders, ...(drivesData.drives ?? [])];
    }
  }
  res.json({ files: folders });
});

adminDriveRouter.get('/drive/files', async (req, res) => {
  const accessToken = await getValidAccessToken();
  if (!accessToken) return res.status(401).json({ error: 'Google Drive not connected' });
  const q = req.query.q;
  if (!q) return res.status(400).json({ error: 'Missing q parameter' });
  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(String(q))}&fields=files(id,name,mimeType)&orderBy=name&pageSize=1000&${SHARED_DRIVE_PARAMS}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!driveRes.ok) return forwardDriveError(driveRes, res, 'Dateien konnten nicht geladen werden.');
  res.json(await driveRes.json());
});

adminDriveRouter.get('/drive/sync', async (req, res) => {
  const accessToken = await getValidAccessToken();
  if (!accessToken) return res.status(401).json({ error: 'Google Drive not connected' });

  const folderId = req.query.folder_id;
  const galleryId = req.query.gallery_id;
  if (!folderId || !galleryId) return res.status(400).json({ error: 'Missing folder_id or gallery_id' });

  const query = encodeURIComponent(
    `'${folderId}' in parents and (mimeType contains 'image/' or mimeType contains 'video/') and trashed=false`,
  );
  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,mimeType,thumbnailLink,webViewLink)&orderBy=name&pageSize=1000&${SHARED_DRIVE_PARAMS}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!driveRes.ok) return forwardDriveError(driveRes, res, 'Dateien konnten nicht geladen werden.');

  const filesData = await driveRes.json();
  const files = filesData.files ?? [];

  const existing = db.prepare('SELECT preview_url FROM gallery_photos WHERE gallery_id = ?').all(galleryId);
  const existingUrls = new Set(existing.map((p) => p.preview_url));

  const proxyBase = `${env.siteOrigin || `${req.protocol}://${req.get('host')}`}/api/drive/image`;
  const now = new Date().toISOString();
  let inserted = 0;
  const insertStmt = db.prepare(
    `INSERT INTO gallery_photos (id, gallery_id, title, preview_url, original_url, sort_order, media_type, video_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  files.forEach((f, idx) => {
    const previewUrl = `${proxyBase}?file_id=${f.id}&size=thumbnail`;
    if (existingUrls.has(previewUrl)) return;
    const isVideo = f.mimeType?.includes('video/') ?? false;
    insertStmt.run(
      crypto.randomUUID(),
      galleryId,
      f.name.replace(/\.[^/.]+$/, ''),
      previewUrl,
      `${proxyBase}?file_id=${f.id}&size=full`,
      existing.length + idx + 1,
      isVideo ? 'video' : 'photo',
      isVideo ? `${proxyBase}?file_id=${f.id}&size=full` : null,
      now,
    );
    inserted += 1;
  });

  res.json({ total: files.length, inserted, skipped: files.length - inserted });
});
