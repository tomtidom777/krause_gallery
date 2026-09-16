// Automatic safety-net backup of the SQLite database file, taken on server
// startup before any schema migration runs (server/db.js). Cheap (a single
// file copy) since everything lives in one SQLite file. Throttled so that
// restarting the dev server (`node --watch`) repeatedly doesn't spam backups,
// and pruned so the backups directory doesn't grow forever.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../env.js';

const backupDir = path.join(env.dataDir, 'backups');
const MIN_INTERVAL_MS = 10 * 60 * 1000; // don't back up more than once per 10 min
const KEEP_COUNT = 20;

function listBackups() {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('gallery-') && f.endsWith('.db'))
    .map((f) => ({ name: f, mtimeMs: fs.statSync(path.join(backupDir, f)).mtimeMs }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function pruneOldBackups() {
  const backups = listBackups();
  for (const { name } of backups.slice(KEEP_COUNT)) {
    fs.unlinkSync(path.join(backupDir, name));
  }
}

/** No-op for a brand-new install (nothing to back up yet). */
export function backupDatabaseIfExists() {
  if (!fs.existsSync(env.dbPath)) return;

  const existing = listBackups();
  if (existing.length > 0 && Date.now() - existing[0].mtimeMs < MIN_INTERVAL_MS) {
    return; // recent backup already exists — likely a dev-server restart
  }

  fs.mkdirSync(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(backupDir, `gallery-${timestamp}-${crypto.randomUUID()}.db`);
  fs.copyFileSync(env.dbPath, dest);
  console.log(`[krause-gallery] Datenbank-Backup erstellt: ${dest}`);
  pruneOldBackups();
}
