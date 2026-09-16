import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(currentDir, '..');
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(projectRoot, 'data');

fs.mkdirSync(dataDir, { recursive: true });

const uploadsDir = path.join(dataDir, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

// Root folder for original gallery photos/videos uploaded from the admin's
// PC (server/routes/galleries.js media-upload endpoint) — kept separate
// from dataDir (small: just the DB + cover images) so it can point at a
// different, larger disk. In Docker, mount this at a host path of your
// choice via the MEDIA_HOST_DIR variable (docker-compose.yml); outside
// Docker it defaults to data/media with no extra setup.
const mediaDir = process.env.MEDIA_DIR
  ? path.resolve(process.env.MEDIA_DIR)
  : path.join(dataDir, 'media');
fs.mkdirSync(mediaDir, { recursive: true });

// Local cache of full-resolution Google Drive images (server/lib/driveCache.js)
// — bounded by a configurable quota (site_settings.drive_cache_quota_mb),
// LRU-evicted. Own mountable root (like mediaDir) rather than nested under
// dataDir, since an admin may want it on a different/faster disk than the
// small app database.
const driveCacheDir = process.env.DRIVE_CACHE_DIR
  ? path.resolve(process.env.DRIVE_CACHE_DIR)
  : path.join(dataDir, 'drive-cache');
fs.mkdirSync(driveCacheDir, { recursive: true });

const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(dataDir, 'gallery.db');

// The admin login is intentionally static (single admin, no user table):
// credentials come from the environment so they can be set per-deployment
// (e.g. via docker-compose / .env) instead of living in a database.
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  ADMIN_PASSWORD = crypto.randomBytes(9).toString('base64url');
  console.warn(
    '\n[krause-gallery] WARNUNG: ADMIN_PASSWORD ist nicht gesetzt.\n' +
      `[krause-gallery] Es wurde ein zufälliges Passwort erzeugt: ${ADMIN_PASSWORD}\n` +
      '[krause-gallery] Setze ADMIN_USERNAME und ADMIN_PASSWORD in deiner .env-Datei, damit sich das Passwort nicht bei jedem Neustart ändert.\n',
  );
}

// SESSION_SECRET signs admin login cookies. If it's not provided via env,
// generate one once and persist it next to the database so sessions survive
// restarts without forcing every deployment to pick a secret up front.
const secretPath = path.join(dataDir, '.session_secret');
let SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET) {
  if (fs.existsSync(secretPath)) {
    SESSION_SECRET = fs.readFileSync(secretPath, 'utf8').trim();
  } else {
    SESSION_SECRET = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(secretPath, SESSION_SECRET, { mode: 0o600 });
  }
}

// SITE_ORIGIN is used verbatim to build the Google Drive OAuth redirect URI
// (server/routes/drive.js), so a value without a scheme (e.g. just
// "example.com" instead of "https://example.com") produces a malformed
// redirect_uri that Google rejects with a cryptic "Fehler 400:
// invalid_request" — normalize it defensively instead of failing silently.
let SITE_ORIGIN = (process.env.SITE_ORIGIN || '').trim().replace(/\/+$/, '');
if (SITE_ORIGIN && !/^https?:\/\//i.test(SITE_ORIGIN)) {
  console.warn(
    `\n[krause-gallery] WARNUNG: SITE_ORIGIN="${SITE_ORIGIN}" hat kein http(s):// davor.\n` +
      `[krause-gallery] Nehme "https://${SITE_ORIGIN}" an — bitte SITE_ORIGIN in der .env korrigieren.\n`,
  );
  SITE_ORIGIN = `https://${SITE_ORIGIN}`;
}

export const env = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  dataDir,
  uploadsDir,
  mediaDir,
  driveCacheDir,
  dbPath,
  adminUsername: ADMIN_USERNAME,
  adminPassword: ADMIN_PASSWORD,
  sessionSecret: SESSION_SECRET,
  siteOrigin: SITE_ORIGIN,
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  // Separate from the OAuth client id/secret — a simple API key (Google
  // Cloud Console -> Credentials -> Create Credentials -> API key),
  // restricted to the Picker API. Only needed for the native Google Picker
  // popup (server/routes/drive.js's picker-config endpoint); the OAuth
  // connect/sync flow works without it.
  googleApiKey: process.env.GOOGLE_API_KEY || '',
  distDir: path.join(projectRoot, 'dist'),
};
