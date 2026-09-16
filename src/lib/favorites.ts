const KEY = 'krause_favorites';

export type FavoriteEntry = {
  photoId: string;
  galleryId: string;
  previewUrl: string;
  originalUrl: string;
  title: string;
  galleryName: string;
  /** Set when the photo came from a gallery with watermarking enabled — download is blocked for these. */
  watermarked?: boolean;
};

export function loadFavorites(): FavoriteEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as FavoriteEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveFavorites(list: FavoriteEntry[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function toggleFavorite(entry: FavoriteEntry): FavoriteEntry[] {
  const list = loadFavorites();
  const idx = list.findIndex((f) => f.photoId === entry.photoId);
  if (idx >= 0) list.splice(idx, 1);
  else list.unshift(entry);
  saveFavorites(list);
  return list;
}

export function isFavorite(photoId: string): boolean {
  return loadFavorites().some((f) => f.photoId === photoId);
}
