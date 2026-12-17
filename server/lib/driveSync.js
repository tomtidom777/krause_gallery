// Shared sync engine for one linked Drive folder (server/routes/galleries.js's
// admin endpoints and server/lib/driveAutoSync.js's background poller both
// call this) -- lists the folder's current photos/videos, inserts any not
// already imported into the gallery, and removes gallery_photos rows that
// *this specific folder link* previously created but that Drive no longer
// has, mirroring the folder's current contents.
import crypto from 'node:crypto';
import { db } from '../db.js';
import { getValidAccessToken } from './drive.js';

// Included on every files.list call: without these, folders/files that live
// in a Shared Drive silently come back empty. Harmless no-op otherwise.
const SHARED_DRIVE_PARAMS = 'supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives';

async function listDriveMediaFiles(accessToken, folderId) {
  const query = encodeURIComponent(
    `'${folderId}' in parents and (mimeType contains 'image/' or mimeType contains 'video/' or mimeType contains 'audio/') and trashed=false`,
  );
  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,mimeType)&orderBy=name&pageSize=1000&${SHARED_DRIVE_PARAMS}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!driveRes.ok) {
    const body = await driveRes.text().catch(() => '');
    let message = 'Dateien konnten nicht geladen werden.';
    try {
      message = JSON.parse(body)?.error?.message || message;
    } catch {
      /* not JSON, keep fallback */
    }
    throw new Error(message);
  }
  const data = await driveRes.json();
  return data.files ?? [];
}

// folderRef: a row from gallery_drive_folders (id, gallery_id, folder_id, ...).
export async function syncDriveFolder(folderRef) {
  const accessToken = await getValidAccessToken();
  if (!accessToken) throw new Error('Google Drive not connected');

  const files = await listDriveMediaFiles(accessToken, folderRef.folder_id);
  const currentFileIds = new Set(files.map((f) => f.id));

  // Relative URLs (not prefixed with a host) so they keep working
  // regardless of which domain the site is reachable at, resolved by the
  // browser against whatever origin the page itself is loaded from.
  const proxyBase = '/api/drive/image';

  // Dedup scope is the whole gallery, not just this folder link -- the same
  // Drive file might already be present via another folder link, an
  // individually-picked file, or (pre-this-feature) the old single-folder
  // sync, and none of those should be re-imported as a duplicate.
  const existing = db
    .prepare('SELECT drive_file_id FROM gallery_photos WHERE gallery_id = ? AND drive_file_id IS NOT NULL')
    .all(folderRef.gallery_id);
  const existingFileIds = new Set(existing.map((p) => p.drive_file_id));

  const maxSortRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM gallery_photos WHERE gallery_id = ?')
    .get(folderRef.gallery_id);
  let nextSort = (maxSortRow?.m ?? 0) + 1;

  const insertStmt = db.prepare(
    `INSERT INTO gallery_photos (id, gallery_id, title, preview_url, original_url, sort_order, media_type, video_url, drive_file_id, drive_folder_ref_id, section_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const now = new Date().toISOString();
  let inserted = 0;
  for (const f of files) {
    if (existingFileIds.has(f.id)) continue;
    const isVideo = f.mimeType?.includes('video/') ?? false;
    const isAudio = f.mimeType?.includes('audio/') ?? false;
    const fullUrl = `${proxyBase}?file_id=${f.id}&size=full`;
    insertStmt.run(
      crypto.randomUUID(),
      folderRef.gallery_id,
      f.name.replace(/\.[^/.]+$/, ''),
      // Audio has no Drive thumbnail: point the preview at the file itself,
      // which the site renders as the generated "MP3 display" cover.
      isAudio ? fullUrl : `${proxyBase}?file_id=${f.id}&size=thumbnail`,
      fullUrl,
      nextSort++,
      isVideo ? 'video' : isAudio ? 'audio' : 'photo',
      isVideo || isAudio ? fullUrl : null,
      f.id,
      folderRef.id,
      folderRef.section_id ?? null,
      now,
    );
    inserted += 1;
  }

  // Mirror removals -- only rows this folder link itself created
  // (drive_folder_ref_id = folderRef.id), never a photo added any other way.
  const managedRows = db
    .prepare('SELECT id, drive_file_id FROM gallery_photos WHERE drive_folder_ref_id = ?')
    .all(folderRef.id);
  let removed = 0;
  const deleteStmt = db.prepare('DELETE FROM gallery_photos WHERE id = ?');
  for (const row of managedRows) {
    if (!currentFileIds.has(row.drive_file_id)) {
      deleteStmt.run(row.id);
      removed += 1;
    }
  }

  db.prepare('UPDATE gallery_drive_folders SET last_synced_at = ? WHERE id = ?').run(now, folderRef.id);

  return { inserted, removed, total: files.length };
}
