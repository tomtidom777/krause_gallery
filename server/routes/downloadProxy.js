// Bulk "Alle herunterladen" (GalleryView.tsx/FavoritesView.tsx) builds a ZIP
// client-side with JSZip, which needs every photo's bytes as a same-origin
// fetch() response -- fetch() enforces CORS, so a photo whose original_url
// points at a foreign origin (a URL an admin pasted directly rather than one
// served by this app itself, or an old absolute Drive URL predating the
// relative-URL fix) would fail silently and get dropped from the ZIP. This
// endpoint is that same-origin escape hatch: the browser only ever talks to
// our own origin, and *this* server fetches the real file server-side, where
// there's no CORS to enforce at all.
import dns from 'node:dns/promises';
import net from 'node:net';
import express from 'express';

export const publicDownloadProxyRouter = express.Router();

const FETCH_TIMEOUT_MS = 20_000;
// Matches the generic upload cap (server/routes/uploads.js) -- a sane upper
// bound for a single gallery photo/video, and enough to stop a misused URL
// from streaming something unbounded through this server.
const MAX_BYTES = 200 * 1024 * 1024;

function isPrivateAddress(address, family) {
  if (family === 6) {
    return address === '::1' || address.startsWith('fc') || address.startsWith('fd') || address.startsWith('fe80');
  }
  const parts = address.split('.').map(Number);
  const [a, b] = parts;
  return (
    a === 127 ||
    a === 10 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

async function isSafeTarget(urlString) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const hostname = parsed.hostname;
  if (net.isIP(hostname)) {
    return !isPrivateAddress(hostname, net.isIP(hostname) === 6 ? 6 : 4);
  }
  if (hostname === 'localhost') return false;
  try {
    const results = await dns.lookup(hostname, { all: true });
    return results.every((r) => !isPrivateAddress(r.address, r.family));
  } catch {
    return false;
  }
}

publicDownloadProxyRouter.get('/download-proxy', async (req, res) => {
  const target = req.query.url;
  if (typeof target !== 'string' || !target) {
    return res.status(400).send('Missing url');
  }
  if (!(await isSafeTarget(target))) {
    return res.status(400).send('URL not allowed');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const upstream = await fetch(target, { signal: controller.signal, redirect: 'follow' });
    if (!upstream.ok || !upstream.body) {
      return res.status(502).send('Upstream fetch failed');
    }
    const contentLength = Number(upstream.headers.get('content-length') ?? '0');
    if (contentLength > MAX_BYTES) {
      return res.status(502).send('File too large');
    }
    res.set('Content-Type', upstream.headers.get('content-type') ?? 'application/octet-stream');
    res.set('Cache-Control', 'private, no-store');

    let sent = 0;
    for await (const chunk of upstream.body) {
      sent += chunk.length;
      if (sent > MAX_BYTES) {
        res.destroy();
        return;
      }
      if (!res.write(chunk)) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
  } catch {
    if (!res.headersSent) res.status(502).send('Upstream fetch failed');
    else res.destroy();
  } finally {
    clearTimeout(timeout);
  }
});
