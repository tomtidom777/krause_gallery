// Local, server-side storage for gallery photos/videos uploaded from the
// admin's own PC — an alternative/parallel source to Google Drive. Files
// live under env.mediaDir, one subfolder per gallery, and are referenced
// from gallery_photos exactly like Drive-sourced rows (same table, same
// unified photo list) via a public /media/<folder>/<file> URL.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Jimp } from 'jimp';
import { db } from '../db.js';
import { env } from '../env.js';

// Max width for the resized preview used in gallery/portfolio grids (the
// masonry layout renders photos at a fixed column width well under this,
// so this comfortably covers even a wide desktop/retina column).
const PREVIEW_MAX_WIDTH = 1600;

// Generates a resized JPEG preview next to a locally-uploaded photo, so the
// gallery grid doesn't have to load the full, camera-resolution original
// (often several MB) just to show a thumbnail-sized crop -- that was making
// galleries with PC-uploaded photos take forever to load. Pure-JS (Jimp),
// no native/image-library build step, matching this project's "no
// Python/C++ build tools needed" constraint. Returns the preview's own
// filename on success, or null if the file couldn't be decoded as an image
// (caller should then just fall back to using the original for both).
export async function createImagePreview(originalPath, destDir) {
  try {
    const image = await Jimp.read(originalPath);
    if (image.bitmap.width > PREVIEW_MAX_WIDTH) {
      image.resize({ w: PREVIEW_MAX_WIDTH });
    }
    const filename = `${crypto.randomUUID()}.jpg`;
    await image.write(path.join(destDir, filename));
    return filename;
  } catch {
    return null;
  }
}

const INVALID_CHARS = /[<>:"/\\|?*\x00-\x1F]/g;

function sanitizePart(value) {
  return (value || '').trim().replace(INVALID_CHARS, '').replace(/\s+/g, ' ').slice(0, 60);
}

// "Name+Ort+Datum+UUID" — only the parts that are actually set, so a
// gallery without a venue just gets "Name+Datum+UUID".
export function buildMediaFolderName({ name, venue, date }) {
  const parts = [name, venue, date].map(sanitizePart).filter(Boolean);
  parts.push(crypto.randomUUID());
  return parts.join('+');
}

// Lazily assigns and creates a gallery's media folder on first use, so
// galleries that only ever use Drive/URLs never get an empty folder.
export function ensureGalleryMediaFolder(gallery) {
  if (gallery.media_folder) {
    fs.mkdirSync(path.join(env.mediaDir, gallery.media_folder), { recursive: true });
    return gallery.media_folder;
  }
  const folderName = buildMediaFolderName(gallery);
  fs.mkdirSync(path.join(env.mediaDir, folderName), { recursive: true });
  db.prepare('UPDATE galleries SET media_folder = ? WHERE id = ?').run(folderName, gallery.id);
  return folderName;
}

// Resolves a /media/<...> URL back to a filesystem path, guarding against
// path traversal — used only to clean up files we generated ourselves, but
// checked strictly regardless of where the URL string came from.
function resolveMediaPath(url) {
  if (typeof url !== 'string' || !url.startsWith('/media/')) return null;
  const relative = decodeURIComponent(url.slice('/media/'.length));
  const resolved = path.resolve(env.mediaDir, relative);
  const root = path.resolve(env.mediaDir) + path.sep;
  return resolved.startsWith(root) ? resolved : null;
}

export function deleteMediaFileIfLocal(url) {
  const filePath = resolveMediaPath(url);
  if (!filePath) return;
  fs.rm(filePath, { force: true }, () => {});
}

export function deleteGalleryMediaFolder(mediaFolder) {
  if (!mediaFolder) return;
  const dir = path.join(env.mediaDir, mediaFolder);
  fs.rm(dir, { recursive: true, force: true }, () => {});
}
