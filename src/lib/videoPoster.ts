// Grabs a still frame from a video, in the admin's own browser, as a JPEG --
// used as the video's poster/preview image in the gallery grid. Done
// client-side because the server deliberately has no native media tooling
// (no ffmpeg; see the "no Python/C++ build tools" constraint in AGENTS.md),
// while every browser can already decode the videos it's about to upload.
//
// Works for a local File (before upload) or a same-origin URL (/media/...,
// /api/drive/image?...). Resolves null if the browser can't decode the
// format (e.g. some .mov codecs in Firefox) -- the video then just keeps
// having no poster, same as before.

const MAX_WIDTH = 1600;
const TIMEOUT_MS = 20_000;

export function captureVideoFrame(source: File | string): Promise<Blob | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const objectUrl = typeof source === 'string' ? null : URL.createObjectURL(source);
    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(blob);
    };
    const timer = setTimeout(() => finish(null), TIMEOUT_MS);

    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.onerror = () => finish(null);
    video.onloadedmetadata = () => {
      // A second in (or 10% for very short clips) avoids the black first
      // frame many cameras record.
      const target = Math.min(1, (video.duration || 0) * 0.1);
      video.currentTime = Number.isFinite(target) ? target : 0;
    };
    video.onseeked = () => {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) return finish(null);
      const scale = Math.min(1, MAX_WIDTH / w);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return finish(null);
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => finish(blob), 'image/jpeg', 0.85);
      } catch {
        finish(null); // tainted canvas (cross-origin source)
      }
    };
    video.src = objectUrl ?? (source as string);
  });
}
