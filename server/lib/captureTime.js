// Capture time ("Aufnahmezeit") for gallery photos, used by the admin's
// "Nach Aufnahmezeit sortieren" -- handy when a gallery mixes photos from
// several cameras/folders whose file names don't sort chronologically.
//
// Sources, in order:
//  - PC-uploaded JPEGs: EXIF DateTimeOriginal, parsed straight from the file
//    (tiny hand-rolled reader below -- no extra dependency, in keeping with
//    the project's pure-JS/no-native-build constraint).
//  - Drive files: Drive's own imageMediaMetadata.time (Drive already parsed
//    the EXIF), else the file's createdTime.
// Results are cached in gallery_photos.taken_at so a re-sort is instant.
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db.js';
import { env } from '../env.js';
import { getValidAccessToken } from './drive.js';

// "2026:09:06 21:14:03" -> "2026-09-06T21:14:03" (camera-local time, no zone
// -- fine for ordering photos of one event against each other).
function exifDateToIso(value) {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value || '');
  if (!m || m[1] === '0000') return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
}

/**
 * Reads EXIF DateTimeOriginal (falling back to DateTime) from a JPEG buffer.
 * Returns an ISO-like local timestamp string or null.
 */
export function readExifDate(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null; // not a JPEG
  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) return null;
    const marker = buf[offset + 1];
    const size = buf.readUInt16BE(offset + 2);
    if (marker === 0xe1 && buf.toString('latin1', offset + 4, offset + 10) === 'Exif\0\0') {
      return readTiffDate(buf, offset + 10, Math.min(buf.length, offset + 2 + size));
    }
    if (marker === 0xda || marker === 0xd9) return null; // image data started, no EXIF
    offset += 2 + size;
  }
  return null;
}

function readTiffDate(buf, tiffStart, end) {
  if (tiffStart + 8 > end) return null;
  const order = buf.toString('latin1', tiffStart, tiffStart + 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return null;
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));

  const readIfd = (ifdOffset) => {
    const tags = new Map();
    const start = tiffStart + ifdOffset;
    if (start + 2 > end) return tags;
    const count = u16(start);
    for (let i = 0; i < count; i++) {
      const entry = start + 2 + i * 12;
      if (entry + 12 > end) break;
      tags.set(u16(entry), { type: u16(entry + 2), count: u32(entry + 4), valueOffset: entry + 8 });
    }
    return tags;
  };
  const readAscii = (tag) => {
    if (!tag || tag.type !== 2) return null;
    const at = tag.count <= 4 ? tag.valueOffset : tiffStart + u32(tag.valueOffset);
    if (at + tag.count > end) return null;
    return buf.toString('latin1', at, at + tag.count).replace(/\0+$/, '');
  };

  const ifd0 = readIfd(u32(tiffStart + 4));
  const exifPointer = ifd0.get(0x8769);
  if (exifPointer) {
    const exif = readIfd(u32(exifPointer.valueOffset));
    const original = exifDateToIso(readAscii(exif.get(0x9003))) || exifDateToIso(readAscii(exif.get(0x9004)));
    if (original) return original;
  }
  return exifDateToIso(readAscii(ifd0.get(0x0132)));
}

function localMediaPath(url) {
  if (typeof url !== 'string' || !url.startsWith('/media/')) return null;
  const resolved = path.resolve(env.mediaDir, decodeURIComponent(url.slice('/media/'.length)));
  return resolved.startsWith(path.resolve(env.mediaDir) + path.sep) ? resolved : null;
}

function readLocalCaptureTime(url) {
  const filePath = localMediaPath(url);
  if (!filePath) return null;
  try {
    // EXIF lives in the first APP1 segment, which is at most 64 KB.
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(128 * 1024);
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    return readExifDate(buf.subarray(0, bytes));
  } catch {
    return null;
  }
}

async function readDriveCaptureTime(fileId, accessToken) {
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=imageMediaMetadata(time),createdTime&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) return null;
    const data = await res.json();
    return exifDateToIso(data.imageMediaMetadata?.time) || (data.createdTime ? data.createdTime.slice(0, 19) : null);
  } catch {
    return null;
  }
}

/**
 * Fills in taken_at for every photo of a gallery that doesn't have it yet,
 * then rewrites sort_order chronologically. Photos whose capture time can't
 * be determined keep their current relative order, after all dated ones.
 * Returns { sorted, undated }.
 */
export async function sortGalleryByCaptureTime(galleryId) {
  const photos = db
    .prepare('SELECT id, original_url, drive_file_id, taken_at, sort_order FROM gallery_photos WHERE gallery_id = ? ORDER BY sort_order ASC')
    .all(galleryId);

  const missing = photos.filter((p) => !p.taken_at);
  const needsDrive = missing.some((p) => p.drive_file_id);
  const accessToken = needsDrive ? await getValidAccessToken().catch(() => null) : null;
  const update = db.prepare('UPDATE gallery_photos SET taken_at = ? WHERE id = ?');

  // Small concurrency limit so a 300-photo Drive gallery doesn't hammer the API.
  let next = 0;
  async function worker() {
    while (next < missing.length) {
      const photo = missing[next++];
      let takenAt = readLocalCaptureTime(photo.original_url);
      if (!takenAt && photo.drive_file_id && accessToken) {
        takenAt = await readDriveCaptureTime(photo.drive_file_id, accessToken);
      }
      if (takenAt) {
        photo.taken_at = takenAt;
        update.run(takenAt, photo.id);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, missing.length) }, worker));

  const ordered = [...photos].sort((a, b) => {
    if (a.taken_at && b.taken_at) return a.taken_at.localeCompare(b.taken_at) || a.sort_order - b.sort_order;
    if (a.taken_at) return -1;
    if (b.taken_at) return 1;
    return a.sort_order - b.sort_order;
  });
  const setOrder = db.prepare('UPDATE gallery_photos SET sort_order = ? WHERE id = ?');
  ordered.forEach((photo, idx) => setOrder.run(idx + 1, photo.id));

  return { sorted: ordered.length, undated: ordered.filter((p) => !p.taken_at).length };
}
