// Local disk cache for full-resolution Google Drive images (the "original"
// size used for lightbox viewing / downloads) — Drive's own API can be slow
// and is subject to rate limits, so repeat views of the same photo are
// served from disk instead of re-fetching Drive every time. A genuine
// thumbnail response is never cached here (small, cheap, and Drive serves
// it from its own CDN already) — only the rare case where the image proxy
// (server/routes/drive.js) had to fall back to serving the *full* image as
// a stand-in thumbnail (Drive hadn't generated a real one yet) shares this
// same cache, so that fallback isn't repeated on every page load.
//
// Bounded by a configurable quota (site_settings.drive_cache_quota_mb),
// enforced via simple LRU eviction: each cached file's mtime is bumped on
// every read, so "oldest mtime" == "least recently used". No separate
// index/database is needed — a tiny `<fileId>.ct` sidecar file next to each
// cached `<fileId>` just remembers its Content-Type.
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env.js';
import { db } from '../db.js';

function cachePath(fileId) {
  // fileId comes from Google Drive API responses, not user input, but stay
  // defensive: reject anything that isn't a plausible bare identifier.
  if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) throw new Error('Invalid file id');
  return path.join(env.driveCacheDir, fileId);
}

export function readCachedIfExists(fileId) {
  const filePath = cachePath(fileId);
  if (!fs.existsSync(filePath)) return null;
  const ctPath = `${filePath}.ct`;
  const contentType = fs.existsSync(ctPath) ? fs.readFileSync(ctPath, 'utf8').trim() : 'image/jpeg';
  const buffer = fs.readFileSync(filePath);
  const now = new Date();
  fs.utimesSync(filePath, now, now); // mark as recently used
  return { buffer, contentType };
}

export function writeCached(fileId, buffer, contentType) {
  const filePath = cachePath(fileId);
  fs.writeFileSync(filePath, buffer);
  fs.writeFileSync(`${filePath}.ct`, contentType || 'image/jpeg');
  enforceQuota();
}

function getQuotaBytes() {
  const row = db.prepare('SELECT drive_cache_quota_mb FROM site_settings WHERE id = 1').get();
  return (row?.drive_cache_quota_mb ?? 5120) * 1024 * 1024;
}

function listCachedFiles() {
  return fs
    .readdirSync(env.driveCacheDir)
    .filter((f) => !f.endsWith('.ct'))
    .map((f) => {
      const full = path.join(env.driveCacheDir, f);
      const stat = fs.statSync(full);
      return { name: f, full, size: stat.size, mtimeMs: stat.mtimeMs };
    });
}

function enforceQuota() {
  const quotaBytes = getQuotaBytes();
  const files = listCachedFiles();
  let total = files.reduce((sum, f) => sum + f.size, 0);
  if (total <= quotaBytes) return;

  files.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest (least recently used) first
  for (const file of files) {
    if (total <= quotaBytes) break;
    fs.unlinkSync(file.full);
    const ctFile = `${file.full}.ct`;
    if (fs.existsSync(ctFile)) fs.unlinkSync(ctFile);
    total -= file.size;
  }
}

export function getCacheStatus() {
  const files = listCachedFiles();
  const usedBytes = files.reduce((sum, f) => sum + f.size, 0);
  return { usedBytes, fileCount: files.length, quotaBytes: getQuotaBytes() };
}

export function clearCache() {
  for (const entry of fs.readdirSync(env.driveCacheDir)) {
    fs.unlinkSync(path.join(env.driveCacheDir, entry));
  }
}
