// Background auto-sync: periodically re-checks every linked Drive folder
// (across all galleries) so new photos show up, and photos removed from
// Drive disappear again, without an admin having to click "Sync" — the
// "dynamic source" behaviour. Purely additive to the manual sync endpoints
// in server/routes/galleries.js, which call the same syncDriveFolder().
import { db } from '../db.js';
import { driveConnected } from './drive.js';
import { syncDriveFolder } from './driveSync.js';

const INTERVAL_MS = 15 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 30 * 1000;

let running = false;

async function runAutoSync() {
  if (running) return;
  if (!driveConnected()) return;
  const folders = db.prepare('SELECT * FROM gallery_drive_folders').all();
  if (folders.length === 0) return;

  running = true;
  try {
    for (const folder of folders) {
      try {
        const result = await syncDriveFolder(folder);
        if (result.inserted > 0 || result.removed > 0) {
          console.log(
            `[krause-gallery] Drive-Auto-Sync: Ordner "${folder.folder_name || folder.folder_id}" — ` +
              `${result.inserted} neu, ${result.removed} entfernt.`,
          );
        }
      } catch (err) {
        console.error(
          `[krause-gallery] Drive-Auto-Sync fehlgeschlagen für Ordner "${folder.folder_name || folder.folder_id}":`,
          err.message,
        );
      }
    }
  } finally {
    running = false;
  }
}

export function startDriveAutoSync() {
  setTimeout(runAutoSync, FIRST_RUN_DELAY_MS);
  setInterval(runAutoSync, INTERVAL_MS);
}
