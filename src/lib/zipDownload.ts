import JSZip from 'jszip';

export interface ZipPhoto {
  title: string;
  original_url: string;
  video_url?: string | null;
  media_type?: string;
}

function filenameFor(photo: ZipPhoto, index: number, usedNames: Set<string>): string {
  const url = photo.media_type === 'video' && photo.video_url ? photo.video_url : photo.original_url;
  const extMatch = url.match(/\.([a-zA-Z0-9]{2,5})(?:[?#]|$)/);
  const ext = extMatch ? extMatch[1] : photo.media_type === 'video' ? 'mp4' : 'jpg';
  // eslint-disable-next-line no-control-regex -- strips filesystem-unsafe chars incl. control chars
  const base = (photo.title || `foto-${index + 1}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || `foto-${index + 1}`;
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
 * Fetches each photo as a blob and bundles them into a single ZIP download.
 * Files that fail to fetch (e.g. CORS-blocked external URLs) are skipped;
 * the number of skipped files is returned so the caller can report it.
 */
export async function downloadPhotosAsZip(
  photos: ZipPhoto[],
  zipName: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ skipped: number }> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  let skipped = 0;

  for (let i = 0; i < photos.length; i += 1) {
    const photo = photos[i];
    const url = photo.media_type === 'video' && photo.video_url ? photo.video_url : photo.original_url;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      zip.file(filenameFor(photo, i, usedNames), blob);
    } catch {
      skipped += 1;
    }
    onProgress?.(i + 1, photos.length);
  }

  const content = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(content);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${zipName}.zip`;
  a.click();
  URL.revokeObjectURL(url);

  return { skipped };
}
