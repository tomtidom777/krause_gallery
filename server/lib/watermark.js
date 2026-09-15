// Applies the globally-configured watermark (an uploaded image, or text) to
// a photo, for galleries that have watermarking switched on. Real pixel
// compositing via jimp (pure JS, no native deps — same philosophy as the
// rest of the project) rather than a CSS overlay that would be gone the
// moment someone downloads the file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Jimp, JimpMime, loadFont, measureText } from 'jimp';
import { SANS_64_WHITE, SANS_32_WHITE } from 'jimp/fonts';
import { db } from '../db.js';
import { env } from '../env.js';
import { fetchSourceImage } from './imageSource.js';

const MARGIN_RATIO = 0.03;
const IMAGE_WATERMARK_WIDTH_RATIO = 0.22;
const WATERMARK_OPACITY = 0.55;

export function getWatermarkConfig() {
  const row = db.prepare('SELECT watermark_mode, watermark_text, watermark_image_url FROM site_settings WHERE id = 1').get();
  return {
    mode: row?.watermark_mode ?? 'none',
    text: row?.watermark_text ?? '',
    imageUrl: row?.watermark_image_url ?? '',
  };
}

export function isWatermarkConfigured(config) {
  if (config.mode === 'image') return !!config.imageUrl;
  if (config.mode === 'text') return !!config.text.trim();
  return false;
}

async function addImageWatermark(base, imageUrl) {
  const wmBuffer = await fetchSourceImage(imageUrl);
  const wm = await Jimp.read(wmBuffer);
  const targetWidth = Math.max(20, Math.round(base.bitmap.width * IMAGE_WATERMARK_WIDTH_RATIO));
  wm.resize({ w: targetWidth });
  wm.opacity(WATERMARK_OPACITY);
  const margin = Math.round(base.bitmap.width * MARGIN_RATIO);
  base.composite(wm, base.bitmap.width - wm.bitmap.width - margin, base.bitmap.height - wm.bitmap.height - margin);
}

async function addTextWatermark(base, text) {
  const fontDef = base.bitmap.width >= 1400 ? SANS_64_WHITE : SANS_32_WHITE;
  const font = await loadFont(fontDef);
  const textWidth = measureText(font, text);
  const lineHeight = fontDef === SANS_64_WHITE ? 64 : 32;
  const layer = new Jimp({ width: textWidth + 20, height: lineHeight + 20, color: 0x00000000 });
  layer.print({ font, x: 10, y: 10, text });
  layer.opacity(WATERMARK_OPACITY);

  // Shrink the text layer if it would otherwise dwarf a small base image.
  const maxWidth = base.bitmap.width * 0.9;
  if (layer.bitmap.width > maxWidth) {
    layer.resize({ w: Math.round(maxWidth) });
  }

  const margin = Math.round(base.bitmap.width * MARGIN_RATIO);
  base.composite(layer, base.bitmap.width - layer.bitmap.width - margin, base.bitmap.height - layer.bitmap.height - margin);
}

async function applyWatermark(sourceBuffer, config) {
  const img = await Jimp.read(sourceBuffer);
  if (config.mode === 'image' && config.imageUrl) {
    await addImageWatermark(img, config.imageUrl);
  } else if (config.mode === 'text' && config.text.trim()) {
    await addTextWatermark(img, config.text.trim());
  }
  return img.getBuffer(JimpMime.jpeg);
}

function cacheFileNameFor(photoId, variant, sourceUrl, config) {
  const hash = crypto.createHash('sha1');
  hash.update(`${sourceUrl}:${config.mode}:${config.text}:${config.imageUrl}`);
  // Prefixed with photoId/variant so deleteWatermarkCache() can find and
  // remove a photo's cached variants without needing to recompute the hash.
  return `${photoId}-${variant}-${hash.digest('hex')}.jpg`;
}

/**
 * Returns a watermarked JPEG buffer for the given photo/variant, using a
 * disk cache keyed by the photo, the source URL and the current watermark
 * config (so changing the global watermark or the source photo invalidates
 * old cache entries automatically). Throws if the source image can't be
 * fetched or processed — callers should fall back to the un-watermarked URL.
 */
export async function getWatermarkedImage(photoId, variant, sourceUrl) {
  const config = getWatermarkConfig();
  const fileName = cacheFileNameFor(photoId, variant, sourceUrl, config);
  const cachePath = path.join(env.watermarkCacheDir, fileName);

  if (fs.existsSync(cachePath)) {
    return fs.readFileSync(cachePath);
  }

  const sourceBuffer = await fetchSourceImage(sourceUrl);
  const processed = await applyWatermark(sourceBuffer, config);
  fs.writeFileSync(cachePath, processed);
  return processed;
}

/** Removes any cached watermarked variants for a photo (called on photo/gallery delete). */
export function deleteWatermarkCache(photoId) {
  const prefix = `${photoId}-`;
  for (const name of fs.readdirSync(env.watermarkCacheDir)) {
    if (name.startsWith(prefix)) {
      fs.unlinkSync(path.join(env.watermarkCacheDir, name));
    }
  }
}
