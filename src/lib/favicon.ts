// The browser tab icon is set from site_settings.favicon_url at runtime
// (index.html only has a static placeholder) so it can be changed from the
// admin area without a rebuild/redeploy.
export function applyFavicon(url: string) {
  if (!url) return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = url;
}
