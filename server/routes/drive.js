import express from 'express';
import { Readable } from 'node:stream';
import { env } from '../env.js';
import { requireAdmin } from '../auth.js';
import { driveConnected, disconnectDrive, getValidAccessToken, saveTokens } from '../lib/drive.js';
import {
  readCachedIfExists,
  cachedFileIfExists,
  cacheInBackground,
  writeCached,
  getCacheStatus,
  clearCache,
} from '../lib/driveCache.js';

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

function sendImage(res, contentType, buf) {
  res.set('Content-Type', contentType ?? 'image/jpeg');
  res.set('Cache-Control', 'public, max-age=86400');
  res.send(buf);
}

// Google's public, unauthenticated thumbnail endpoint -- no Drive
// connection or access token required at all. Retried once after a short
// delay since it can transiently fail: a burst of many requests at once
// (e.g. right after syncing 50+ photos from one folder) or a file whose
// thumbnail Drive hasn't finished generating yet (common right after the
// file itself was uploaded) both come back non-200 the first time.
async function fetchPublicThumbnail(fileId) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`https://drive.google.com/thumbnail?id=${fileId}&sz=w800`);
    if (res.ok) return res;
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return null;
}

// Authenticated fallback for when the public thumbnail endpoint above
// keeps failing -- asks the Drive API directly for the file's own
// thumbnailLink and fetches that instead. Only usable while Drive is
// actually connected. Returns null (not an error) if Drive simply hasn't
// generated a thumbnail for this file yet -- common for a file that's
// very recently arrived in Drive (e.g. a phone/camera app finished
// uploading it minutes ago), especially across a large batch synced at
// once, where thumbnail generation on Google's side can lag noticeably
// behind the file itself already being fully readable.
async function fetchAuthenticatedThumbnail(fileId, accessToken) {
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=thumbnailLink&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!metaRes.ok) return null;
  const meta = await metaRes.json();
  if (!meta.thumbnailLink) return null;
  const linkRes = await fetch(meta.thumbnailLink, { headers: { Authorization: `Bearer ${accessToken}` } });
  return linkRes.ok ? linkRes : null;
}

async function fetchFullImage(fileId, accessToken, extra = {}) {
  return fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    ...extra,
    headers: { Authorization: `Bearer ${accessToken}`, ...(extra.headers ?? {}) },
  });
}

publicDriveRouter.get('/drive/image', async (req, res) => {
  const fileId = req.query.file_id;
  const size = req.query.size ?? 'full';
  if (!fileId) return res.status(400).send('Missing file_id');

  // Thumbnails never need Drive to be "connected" at all -- they come from
  // Google's public thumbnail service, independent of our OAuth token.
  // Handled first and separately from the full-size path below, which does
  // need a valid access token (it hits the authenticated Drive API).
  if (size === 'thumbnail') {
    // If an earlier request already had to fall back to the full image
    // below (because Drive hadn't generated a real thumbnail yet for this
    // file), it's disk-cached under this same fileId. Try the fast public
    // thumbnail once *without* the retry delay first, so this self-corrects
    // the moment Drive's real thumbnail becomes available -- but if that
    // single quick attempt doesn't succeed, serve the cached fallback
    // immediately instead of repeating the whole slow retry + authenticated
    // + full-image chain on every single page load, which is what made a
    // gallery full of freshly-synced photos take forever to load.
    let cached = null;
    try {
      cached = readCachedIfExists(fileId);
    } catch {
      /* fall through to live fetch on any cache-read problem */
    }
    if (cached) {
      const quick = await fetch(`https://drive.google.com/thumbnail?id=${fileId}&sz=w800`).catch(() => null);
      if (quick?.ok) {
        return sendImage(res, quick.headers.get('content-type'), Buffer.from(await quick.arrayBuffer()));
      }
      return sendImage(res, cached.contentType, cached.buffer);
    }

    const direct = await fetchPublicThumbnail(fileId);
    if (direct) {
      return sendImage(res, direct.headers.get('content-type'), Buffer.from(await direct.arrayBuffer()));
    }
    const accessToken = await getValidAccessToken();
    if (accessToken) {
      const fallback = await fetchAuthenticatedThumbnail(fileId, accessToken);
      if (fallback) {
        return sendImage(res, fallback.headers.get('content-type'), Buffer.from(await fallback.arrayBuffer()));
      }
      // Last resort: no thumbnail exists for this file yet on Google's side
      // at all (not a permissions or rate-limit problem, Drive just hasn't
      // generated one) -- fetch the full original via the same endpoint
      // that already works for lightbox viewing and serve that instead of
      // a broken image. Bigger than an actual thumbnail would be, but a
      // real (if oversized) photo beats a broken-image icon. Cached under
      // the same fileId as the full-size cache, so the *next* request for
      // this file's thumbnail hits the fast path above instead of repeating
      // this whole chain -- it self-corrects to a proper small thumbnail
      // once Drive catches up, since that fast path always tries the real
      // thumbnail again first.
      const fullRes = await fetchFullImage(fileId, accessToken);
      if (fullRes.ok) {
        const buf = Buffer.from(await fullRes.arrayBuffer());
        const contentType = fullRes.headers.get('content-type');
        try {
          writeCached(fileId, buf, contentType ?? 'image/jpeg');
        } catch (err) {
          console.error('Drive-Cache: Schreiben fehlgeschlagen:', err);
        }
        return sendImage(res, contentType, buf);
      }
    }
    return res.status(404).send('Thumbnail not available');
  }

  // Full-resolution files (lightbox/download, and videos) are cached locally
  // on disk -- thumbnails above are small and already served from Drive's
  // own CDN, so caching them here wouldn't help. A cache hit is streamed
  // with Range support, so a video can start and seek right away.
  let cachedFile = null;
  try {
    cachedFile = cachedFileIfExists(fileId);
  } catch {
    /* fall through to live fetch on any cache-read problem */
  }
  if (cachedFile) {
    return res.sendFile(cachedFile.path, {
      headers: { 'Content-Type': cachedFile.contentType, 'Cache-Control': 'public, max-age=86400' },
    });
  }

  const accessToken = await getValidAccessToken();
  if (!accessToken) return res.status(401).send('Drive not connected');

  // Forward the browser's Range header, so a video plays (and seeks) as it
  // streams instead of waiting for the whole file to arrive here first.
  const range = req.headers.range;
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  let upstream;
  try {
    upstream = await fetchFullImage(fileId, accessToken, {
      headers: range ? { Range: range } : {},
      signal: abort.signal,
    });
  } catch {
    if (!res.headersSent) res.status(502).send('Drive nicht erreichbar');
    return;
  }
  if (!upstream.ok) return res.status(upstream.status).send('Image not found');
  const contentType = upstream.headers.get('content-type') ?? 'application/octet-stream';

  // Photos: small enough to buffer, cache and send in one go (as before).
  if (!range && contentType.startsWith('image/')) {
    const buf = Buffer.from(await upstream.arrayBuffer());
    sendImage(res, contentType, buf);
    try {
      writeCached(fileId, buf, contentType);
    } catch (err) {
      console.error('Drive-Cache: Schreiben fehlgeschlagen:', err);
    }
    return;
  }

  // Videos/audio (or any range request): stream straight through, and fill
  // the disk cache in the background for the next visitor.
  res.status(upstream.status);
  res.set('Content-Type', contentType);
  res.set('Accept-Ranges', 'bytes');
  res.set('Cache-Control', 'public, max-age=86400');
  for (const h of ['content-length', 'content-range']) {
    const v = upstream.headers.get(h);
    if (v) res.set(h, v);
  }
  Readable.fromWeb(upstream.body)
    .on('error', () => res.destroy())
    .pipe(res);
  cacheInBackground(fileId, () => fetchFullImage(fileId, accessToken));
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

// Superseded by POST /admin/galleries/:id/drive-folders(/:folderRefId/sync)
// in server/routes/galleries.js, which supports several linked folders per
// gallery and a real diff-based mirror sync (server/lib/driveSync.js)
// instead of this one-shot, insert-only, single-folder version.
