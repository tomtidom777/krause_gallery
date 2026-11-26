// Server-side <head> tags for the single-page app's index.html: description,
// Open Graph and Twitter-card tags, so a shared link shows a proper preview
// (title, description, cover image) in WhatsApp, Instagram DMs, iMessage,
// Signal, Facebook, etc. -- those crawlers never run JavaScript, so tags set
// at runtime in React would be invisible to them.
//
// A gallery share link is /g/<token> (rather than only /#gallery/<token>)
// precisely so the server knows *which* gallery is being previewed -- the
// part after '#' is never sent to the server. main.tsx turns /g/<token>
// back into /#gallery/<token> client-side before the app renders.
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db.js';
import { env } from '../env.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function siteOrigin(req) {
  return env.siteOrigin || `${req.protocol}://${req.get('host')}`;
}

function absoluteUrl(req, url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${siteOrigin(req)}${url.startsWith('/') ? '' : '/'}${url}`;
}

function formatGermanDate(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

export function siteMeta(req) {
  const s = db.prepare('SELECT site_title, home_tagline, home_name, home_location, logo_url FROM site_settings WHERE id = 1').get() ?? {};
  const tagline = (s.home_tagline || '').replace(/\s*\n\s*/g, ' · ').trim();
  const description =
    tagline || [s.home_name, s.home_location].filter(Boolean).join(' · ') || 'Fotografie & Video — Galerien und Portfolio.';
  return {
    title: s.site_title || 'KRAUSE Gallery — krause.productions',
    description,
    image: absoluteUrl(req, s.logo_url || ''),
    url: `${siteOrigin(req)}/`,
    siteName: s.site_title || 'krause.productions',
    noindex: false,
  };
}

/** Meta for a gallery share link, or null if it isn't publicly viewable. */
export function galleryMeta(req, gallery) {
  const base = siteMeta(req);
  const when = [formatGermanDate(gallery.date), gallery.venue].filter(Boolean).join(' · ');
  const description = [when, gallery.description].filter(Boolean).join(' — ') || base.description;
  return {
    ...base,
    title: `${gallery.name} — ${base.siteName}`,
    description: gallery.protected ? `${description} (passwortgeschützt)` : description,
    image: absoluteUrl(req, gallery.display_cover_url) || base.image,
    url: absoluteUrl(req, req.originalUrl),
    // Privately shared client galleries shouldn't end up in search engines.
    noindex: true,
  };
}

function metaTags(meta) {
  const tags = [
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escapeHtml(meta.siteName)}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.url)}" />`,
    `<meta property="og:locale" content="de_DE" />`,
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}" />`,
  ];
  if (meta.image) tags.push(`<meta property="og:image" content="${escapeHtml(meta.image)}" />`);
  if (meta.noindex) tags.push(`<meta name="robots" content="noindex, nofollow" />`);
  return tags.join('\n    ');
}

let cachedTemplate = null;
function template() {
  // Cached in production (dist/ never changes while running); re-read in
  // development so a rebuild is picked up without restarting.
  if (!cachedTemplate || env.nodeEnv !== 'production') {
    cachedTemplate = fs.readFileSync(path.join(env.distDir, 'index.html'), 'utf8');
  }
  return cachedTemplate;
}

export function renderIndexHtml(meta) {
  return template()
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(meta.title)}</title>`)
    .replace(/<meta name="description"[^>]*>\s*/, '')
    .replace('</head>', `  ${metaTags(meta)}\n  </head>`);
}
