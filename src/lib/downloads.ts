export interface DownloadableFile {
  title: string;
  url: string;
}

function filenameFor(file: DownloadableFile, index: number, usedNames: Set<string>): string {
  const extMatch = file.url.match(/\.([a-zA-Z0-9]{2,5})(?:[?#]|$)/);
  const ext = extMatch ? extMatch[1] : 'jpg';
  // eslint-disable-next-line no-control-regex -- strips filesystem-unsafe chars incl. control chars
  const base = (file.title || `datei-${index + 1}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || `datei-${index + 1}`;
  let name = `${base}.${ext}`;
  let n = 2;
  while (usedNames.has(name)) {
    name = `${base}-${n}.${ext}`;
    n += 1;
  }
  usedNames.add(name);
  return name;
}

/**
 * Triggers a separate browser download for each file, one after another
 * with a short delay between clicks -- firing many <a download> clicks in
 * the same tick makes most browsers treat it as download-popup spam and
 * silently block everything after the first one or two. Downloads straight
 * from each file's own URL (no fetch/blob step), so it works regardless of
 * whether that URL is same-origin, avoiding the CORS/cross-origin fetch
 * failures a blob-based ZIP approach was prone to for photos whose URL
 * doesn't happen to match the site's current origin.
 */
export async function downloadFilesIndividually(
  files: DownloadableFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const usedNames = new Set<string>();
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const a = document.createElement('a');
    a.href = file.url;
    a.download = filenameFor(file, i, usedNames);
    a.target = '_blank';
    a.rel = 'noopener';
    a.click();
    onProgress?.(i + 1, files.length);
    if (i < files.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}
