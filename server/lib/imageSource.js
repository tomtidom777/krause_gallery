// Fetches the raw bytes behind a photo URL regardless of where it actually
// lives — a locally-served file (/media/, /uploads/), a Google Drive proxy
// URL (/api/drive/image?...), or an arbitrary external URL a photo was added
// with manually. Used by server/lib/watermark.js so watermarking works the
// same way no matter which of the three photo sources a gallery uses.
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env.js';
import { getValidAccessToken } from './drive.js';

function readLocalFile(rootDir, relativePath) {
  const resolved = path.resolve(rootDir, `.${relativePath}`);
  if (!resolved.startsWith(path.resolve(rootDir))) {
    throw new Error('Ungültiger Dateipfad.');
  }
  return fs.readFileSync(resolved);
}

export async function fetchSourceImage(url) {
  if (!url) throw new Error('Keine Bild-URL.');

  if (url.startsWith('/media/')) {
    return readLocalFile(env.mediaDir, url.slice('/media'.length));
  }
  if (url.startsWith('/uploads/')) {
    return readLocalFile(env.uploadsDir, url.slice('/uploads'.length));
  }

  if (url.startsWith('/api/drive/image') || url.includes('/api/drive/image')) {
    const qs = url.split('?')[1] ?? '';
    const params = new URLSearchParams(qs);
    const fileId = params.get('file_id');
    const size = params.get('size') ?? 'full';
    if (!fileId) throw new Error('Drive-Datei-ID fehlt.');
    if (size === 'thumbnail') {
      const res = await fetch(`https://drive.google.com/thumbnail?id=${fileId}&sz=w800`);
      if (!res.ok) throw new Error('Drive-Thumbnail konnte nicht geladen werden.');
      return Buffer.from(await res.arrayBuffer());
    }
    const accessToken = await getValidAccessToken();
    if (!accessToken) throw new Error('Google Drive ist nicht verbunden.');
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) throw new Error('Drive-Bild konnte nicht geladen werden.');
    return Buffer.from(await res.arrayBuffer());
  }

  // Arbitrary external URL (pasted in manually).
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Bild konnte nicht geladen werden (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}
