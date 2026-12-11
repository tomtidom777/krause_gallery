import JSZip from 'jszip';

export interface DownloadableFile {
  title: string;
  url: string;
}

// eslint-disable-next-line no-control-regex -- strips filesystem-unsafe chars incl. control chars
const UNSAFE_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;

function filenameFor(file: DownloadableFile, index: number, usedNames: Set<string>): string {
  const extMatch = file.url.match(/\.([a-zA-Z0-9]{2,5})(?:[?#]|$)/);
  const ext = extMatch ? extMatch[1] : 'jpg';
  const base = (file.title || `datei-${index + 1}`).replace(UNSAFE_CHARS, '').trim() || `datei-${index + 1}`;
  let name = `${base}.${ext}`;
  let n = 2;
  while (usedNames.has(name)) {
    name = `${base}-${n}.${ext}`;
    n += 1;
  }
  usedNames.add(name);
  return name;
}

export function sanitizeZipName(name: string): string {
  const cleaned = name.replace(UNSAFE_CHARS, '').trim();
  return `${cleaned || 'fotos'}.zip`;
}

function triggerDownload(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// A same-origin fetch() (relative URL, or an absolute URL that already
// points at this site's own origin -- local media/uploads, or the Drive
// image proxy) works directly. Anything else -- e.g. an admin-pasted URL
// pointing at a foreign domain -- gets routed through /api/download-proxy
// instead, since fetch() enforces CORS and most third-party hosts don't
// send the headers needed to allow it; the proxy fetches server-side,
// where CORS doesn't apply at all, and hands the bytes back same-origin.
export function toFetchable(url: string): string {
  if (url.startsWith("blob:") || url.startsWith("data:")) return url;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin === window.location.origin) return url;
    return `/api/download-proxy?url=${encodeURIComponent(url)}`;
  } catch {
    return url;
  }
}

export interface ZipDownloadResult {
  failed: number;
}

/**
 * Fetches every file's bytes and bundles them into a single ZIP archive,
 * so a "Alle herunterladen" click produces exactly one browser download
 * (a single progress indicator, no popup-blocked flood of individual
 * downloads, nothing to trickle in one-by-one) instead of either a
 * multi-file barrage or files that silently fail because they never went
 * through toFetchable() above. `onProgress` reports the fetch phase
 * (stage "fetching") and then the ZIP-assembly phase (stage "zipping",
 * which can take a moment for many/large files). A file whose fetch fails
 * outright (e.g. the source is unreachable) is skipped and counted in the
 * returned `failed` total rather than aborting the whole ZIP.
 */
export async function downloadFilesAsZip(
  files: DownloadableFile[],
  zipFilename: string,
  onProgress?: (done: number, total: number, stage: 'fetching' | 'zipping') => void,
): Promise<ZipDownloadResult> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  let failed = 0;

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const filename = filenameFor(file, i, usedNames);
    try {
      const res = await fetch(toFetchable(file.url));
      if (!res.ok) throw new Error(String(res.status));
      zip.file(filename, await res.blob());
    } catch {
      failed += 1;
    }
    onProgress?.(i + 1, files.length, 'fetching');
  }

  onProgress?.(files.length, files.length, 'zipping');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const blobUrl = URL.createObjectURL(blob);
  triggerDownload(blobUrl, sanitizeZipName(zipFilename));
  // Give the browser a moment to actually start reading the blob before
  // revoking it -- revoking too early can cancel a download that was still
  // starting up, especially for a large ZIP.
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);

  return { failed };
}
