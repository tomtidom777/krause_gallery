// REST API client for the KRAUSE Gallery backend (server/). Replaces the
// previous @supabase/supabase-js client — every request goes to our own
// Express + SQLite server instead of a managed Supabase project.

const API_BASE = '/api';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  if (res.status === 204) return undefined as T;

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const message = data?.error ?? `Anfrage fehlgeschlagen (${res.status})`;
    throw new ApiError(res.status, message, data?.error);
  }

  return data as T;
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
const put = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) });
const del = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Gallery = {
  id: string;
  name: string;
  date: string;
  venue: string;
  description: string;
  cover_url: string;
  published: boolean;
  unlisted: boolean;
  drive_folder_id: string | null;
  media_folder: string | null;
  created_at: string;
  updated_at: string;
  protected: boolean;
  /** Plain-text share password, only ever populated by the admin gallery
   * list — null if unprotected, and also null for a gallery that was
   * password-protected before this field existed (re-set the password
   * once to make it visible here). */
  password: string | null;
  /** Whether an empty cover_url falls back to the generated name/venue/year
   * banner (true, default) or to the gallery's own first photo (false). */
  auto_cover_banner: boolean;
  /** What to actually render as this gallery's cover — cover_url itself,
   * the first photo when the banner is disabled, or '' (render CoverBanner). */
  display_cover_url: string;
  /** Optional "gültig bis" date (YYYY-MM-DD, inclusive). */
  expires_at: string | null;
  sort_order: number;
  /** Uncropped original a cropped cover was cut from ('' = not cropped). */
  cover_source_url: string;
  /** Editor settings of the cover crop, to reopen it where it left off. */
  cover_crop: CoverCrop | null;
  photo_count?: number;
  share_token?: string;
};

export type CoverCrop = {
  /** Point of the (rotated) source shown at the frame centre, 0..1. */
  cx: number;
  cy: number;
  /** 1 = the image just covers the frame. */
  zoom: number;
  /** Quarter turns clockwise, 0..3. */
  rotation: number;
  flipX: boolean;
  /** 1 = unchanged. */
  brightness: number;
  contrast: number;
  saturation: number;
};

export type GalleryPhoto = {
  id: string;
  gallery_id: string;
  title: string;
  preview_url: string;
  original_url: string;
  sort_order: number;
  media_type: string;
  video_url: string | null;
  watermark_enabled: boolean;
  drive_synced: boolean;
  /** Optional folder ("Ordner") inside the gallery; null = no folder. */
  section_id: string | null;
  created_at: string;
};

export type GallerySection = {
  id: string;
  gallery_id: string;
  name: string;
  sort_order: number;
  created_at: string;
};

export type GalleryDriveFolder = {
  id: string;
  gallery_id: string;
  folder_id: string;
  folder_name: string;
  section_id: string | null;
  last_synced_at: string | null;
  created_at: string;
};

export type PortfolioSettings = {
  id: number;
  title: string;
  description: string;
};

export type PortfolioImage = {
  id: string;
  title: string;
  description: string;
  image_url: string;
  sort_order: number;
  media_type: string;
  video_url: string | null;
  watermark_enabled: boolean;
  /** Portfolio folder, null = "Ohne Ordner". */
  folder_id: string | null;
  /** Shown under the image on the public portfolio (who / where). */
  caption: string;
  created_at: string;
};

export type PortfolioFolder = {
  id: string;
  name: string;
  sort_order: number;
};

export type DriveFolder = {
  id: string;
  name: string;
};

export type WatermarkPosition =
  | 'top-left' | 'top-center' | 'top-right'
  | 'middle-left' | 'middle-center' | 'middle-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';

export type SiteSettings = {
  id: number;
  hero_title: string;
  hero_subtitle: string;
  about_title: string;
  about_subtitle: string;
  about_instagram: string;
  about_email: string;
  about_phone: string;
  about_whatsapp: string;
  home_name: string;
  home_location: string;
  home_tagline: string;
  permalink_base_url: string;
  watermark_mode: 'none' | 'image' | 'text';
  watermark_text: string;
  watermark_image_url: string;
  watermark_opacity: number;
  watermark_position: WatermarkPosition;
  watermark_size: number;
  drive_cache_quota_mb: number;
  impressum_text: string;
  favicon_url: string;
  /** The logo shown in the site header, footer and homepage, plus the admin
   * header and login screen — defaults to the shipped krause.productions
   * logo until an admin uploads their own. */
  logo_url: string;
  datenschutz_text: string;
  site_title: string;
  updated_at: string;
};

export type ActivityEvent = {
  id: string;
  type: 'download' | 'gallery_unlock';
  gallery_id: string | null;
  gallery_name: string;
  detail: string;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Admin auth (static credentials from server env vars — no user table)
// ---------------------------------------------------------------------------

export const authApi = {
  login: (username: string, password: string) => post<{ ok: true }>('/admin/login', { username, password }),
  logout: () => post<{ ok: true }>('/admin/logout'),
  session: () => get<{ authenticated: boolean }>('/admin/session'),
};

// ---------------------------------------------------------------------------
// Galleries
// ---------------------------------------------------------------------------

export const galleriesApi = {
  list: () => get<Gallery[]>('/galleries'),
  photos: (id: string) => get<GalleryPhoto[]>(`/galleries/${id}/photos`),
  sections: (id: string) => get<GallerySection[]>(`/galleries/${id}/sections`),
  unlock: (id: string, password: string) =>
    post<{ photos: GalleryPhoto[]; sections: GallerySection[] }>(`/galleries/${id}/unlock`, { password }),
  byShareToken: (token: string) => get<Gallery>(`/gallery-links/${token}`),
};

export const adminGalleriesApi = {
  list: () => get<Gallery[]>('/admin/galleries'),
  create: (payload: Partial<Gallery>) => post<Gallery>('/admin/galleries', payload),
  update: (id: string, payload: Partial<Gallery>) => put<Gallery>(`/admin/galleries/${id}`, payload),
  remove: (id: string) => del<{ ok: true }>(`/admin/galleries/${id}`),
  reorder: (galleryIds: string[]) => put<Gallery[]>('/admin/galleries/order', { galleryIds }),
  setPassword: (id: string, password: string) =>
    put<{ protected: boolean; password?: string }>(`/admin/galleries/${id}/password`, { password }),
  createLink: (id: string) => post<{ token: string }>(`/admin/galleries/${id}/link`),
  removeLink: (id: string) => del<{ ok: true }>(`/admin/galleries/${id}/link`),
  photos: (id: string) => get<GalleryPhoto[]>(`/admin/galleries/${id}/photos`),
  addPhoto: (id: string, payload: Partial<GalleryPhoto>) =>
    post<GalleryPhoto>(`/admin/galleries/${id}/photos`, payload),
  updatePhoto: (id: string, photoId: string, payload: Partial<GalleryPhoto>) =>
    put<GalleryPhoto>(`/admin/galleries/${id}/photos/${photoId}`, payload),
  removePhoto: (id: string, photoId: string) => del<{ ok: true }>(`/admin/galleries/${id}/photos/${photoId}`),
  removePhotos: (id: string, photoIds: string[]) =>
    del<{ ok: true; deleted: number }>(`/admin/galleries/${id}/photos`, { photoIds }),
  setPhotosWatermark: (id: string, enabled: boolean) =>
    put<{ ok: true; photos: GalleryPhoto[] }>(`/admin/galleries/${id}/photos/watermark-all`, { enabled }),
  driveFolders: (id: string) => get<GalleryDriveFolder[]>(`/admin/galleries/${id}/drive-folders`),
  addDriveFolder: (id: string, folderId: string, folderName: string, sectionId: string | null = null) =>
    post<{ folder: GalleryDriveFolder; inserted: number; removed: number; error?: string }>(
      `/admin/galleries/${id}/drive-folders`,
      { folder_id: folderId, folder_name: folderName, section_id: sectionId },
    ),
  setDriveFolderSection: (id: string, folderRefId: string, sectionId: string | null) =>
    put<GalleryDriveFolder>(`/admin/galleries/${id}/drive-folders/${folderRefId}`, { section_id: sectionId }),
  sections: (id: string) => get<GallerySection[]>(`/admin/galleries/${id}/sections`),
  createSection: (id: string, name: string) => post<GallerySection>(`/admin/galleries/${id}/sections`, { name }),
  renameSection: (id: string, sectionId: string, name: string) =>
    put<GallerySection>(`/admin/galleries/${id}/sections/${sectionId}`, { name }),
  removeSection: (id: string, sectionId: string) => del<{ ok: true }>(`/admin/galleries/${id}/sections/${sectionId}`),
  reorderSections: (id: string, sectionIds: string[]) =>
    put<GallerySection[]>(`/admin/galleries/${id}/sections/order`, { sectionIds }),
  movePhotosToSection: (id: string, photoIds: string[], sectionId: string | null) =>
    put<{ ok: true; updated: number; photos: GalleryPhoto[] }>(`/admin/galleries/${id}/photos/section`, {
      photoIds,
      section_id: sectionId,
    }),
  syncDriveFolder: (id: string, folderRefId: string) =>
    post<{ inserted: number; removed: number; total: number }>(
      `/admin/galleries/${id}/drive-folders/${folderRefId}/sync`,
    ),
  removeDriveFolder: (id: string, folderRefId: string) =>
    del<{ ok: true; removedPhotos: number }>(`/admin/galleries/${id}/drive-folders/${folderRefId}`),
  reorderPhotos: (id: string, photoIds: string[]) =>
    put<{ ok: true; photos: GalleryPhoto[] }>(`/admin/galleries/${id}/photos/order`, { photoIds }),
  sortByCaptureTime: (id: string) =>
    post<{ sorted: number; undated: number; photos: GalleryPhoto[] }>(
      `/admin/galleries/${id}/photos/sort-by-capture-time`,
    ),
  setVideoPoster: async (id: string, photoId: string, poster: Blob): Promise<GalleryPhoto> => {
    const formData = new FormData();
    formData.append('poster', poster, 'poster.jpg');
    const res = await fetch(`${API_BASE}/admin/galleries/${id}/photos/${photoId}/poster`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data?.error ?? `Upload fehlgeschlagen (${res.status})`, data?.error);
    return data as GalleryPhoto;
  },
  /** Back to no own cover (video: early frame, audio: generated MP3 display). */
  removePoster: (id: string, photoId: string) => del<GalleryPhoto>(`/admin/galleries/${id}/photos/${photoId}/poster`),
  /** `posters` maps an index in `files` (a video) to a grabbed JPEG frame. */
  uploadMedia: async (
    id: string,
    files: File[],
    posters: Map<number, Blob> = new Map(),
    sectionId: string | null = null,
  ): Promise<{ inserted: number; photos: GalleryPhoto[] }> => {
    const formData = new FormData();
    if (sectionId) formData.append('section_id', sectionId);
    files.forEach((file) => formData.append('files', file));
    posters.forEach((blob, idx) => formData.append('posters', blob, `poster-${idx}.jpg`));
    const res = await fetch(`${API_BASE}/admin/galleries/${id}/media-upload`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(res.status, data?.error ?? `Upload fehlgeschlagen (${res.status})`, data?.error);
    }
    return data as { inserted: number; photos: GalleryPhoto[] };
  },
};

// ---------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------

export const portfolioApi = {
  get: () =>
    get<{ settings: PortfolioSettings | null; images: PortfolioImage[]; folders: PortfolioFolder[] }>('/portfolio'),
};

export const adminPortfolioApi = {
  saveSettings: (payload: { title: string; description: string }) =>
    put<PortfolioSettings>('/admin/portfolio/settings', payload),
  // Resizes the upload down to a web-friendly preview server-side before
  // it's used as image_url -- see server/routes/portfolio.js for why this
  // is a separate endpoint from uploadsApi.upload() (which stays full-res,
  // shared with cover images/favicon/logo).
  /** `onProgress` gets 0..1 while the file is sent (XHR, so big videos show progress). */
  upload: (file: File, onProgress?: (fraction: number) => void): Promise<{ url: string; media_type?: 'audio' | 'video' }> =>
    new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('file', file);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/admin/portfolio/upload`);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        let data: { url?: string; media_type?: 'audio' | 'video'; error?: string } | null = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          /* not JSON (e.g. a proxy error page) */
        }
        if (xhr.status >= 200 && xhr.status < 300 && data?.url) {
          resolve({ url: data.url, media_type: data.media_type });
        } else {
          const msg =
            data?.error ??
            (xhr.status === 413
              ? 'Datei ist zu groß für den Server davor (Reverse Proxy/Cloudflare).'
              : `Upload fehlgeschlagen (${xhr.status})`);
          reject(new ApiError(xhr.status, msg, data?.error));
        }
      };
      xhr.onerror = () => reject(new ApiError(0, 'Upload abgebrochen – Verbindung verloren.'));
      xhr.send(formData);
    }),
  addImage: (payload: Partial<PortfolioImage>) => post<PortfolioImage>('/admin/portfolio/images', payload),
  updateImage: (id: string, payload: Partial<PortfolioImage>) =>
    put<PortfolioImage>(`/admin/portfolio/images/${id}`, payload),
  removeImage: (id: string) => del<{ ok: true }>(`/admin/portfolio/images/${id}`),
  removeImages: (imageIds: string[]) =>
    del<{ ok: true; deleted: number }>('/admin/portfolio/images', { imageIds }),
  setAllWatermark: (enabled: boolean) =>
    put<{ ok: true; images: PortfolioImage[] }>('/admin/portfolio/images/watermark-all', { enabled }),
  reorderImages: (imageIds: string[]) =>
    put<{ ok: true; images: PortfolioImage[] }>('/admin/portfolio/images/order', { imageIds }),
  moveToFolder: (imageIds: string[], folderId: string | null) =>
    put<{ ok: true; images: PortfolioImage[] }>('/admin/portfolio/images/folder', { imageIds, folder_id: folderId }),
  createFolder: (name: string) => post<PortfolioFolder>('/admin/portfolio/folders', { name }),
  renameFolder: (id: string, name: string) => put<PortfolioFolder>(`/admin/portfolio/folders/${id}`, { name }),
  removeFolder: (id: string) => del<{ ok: true }>(`/admin/portfolio/folders/${id}`),
  reorderFolders: (folderIds: string[]) => put<PortfolioFolder[]>('/admin/portfolio/folders/order', { folderIds }),
};

// ---------------------------------------------------------------------------
// Site settings
// ---------------------------------------------------------------------------

export const siteSettingsApi = {
  get: () => get<SiteSettings | null>('/site-settings'),
  save: (payload: Partial<SiteSettings>) => put<SiteSettings>('/admin/site-settings', payload),
};

// ---------------------------------------------------------------------------
// Google Drive
// ---------------------------------------------------------------------------

export const driveApi = {
  status: () => get<{ connected: boolean }>('/admin/drive/status'),
  connectUrl: () => `${API_BASE}/admin/drive/connect`,
  disconnect: () => post<{ ok: true }>('/admin/drive/disconnect'),
  folders: (parentId?: string) =>
    get<{ files: DriveFolder[] }>(`/admin/drive/folders${parentId ? `?parent_id=${encodeURIComponent(parentId)}` : ''}`),
  files: (q: string) => get<{ files: Array<{ id: string; name: string; mimeType: string }> }>(`/admin/drive/files?q=${encodeURIComponent(q)}`),
  imageUrl: (fileId: string, size: 'thumbnail' | 'full') => `${API_BASE}/drive/image?file_id=${fileId}&size=${size}`,
  pickerConfig: () => get<{ apiKey: string; accessToken: string }>('/admin/drive/picker-config'),
  cacheStatus: () => get<{ usedBytes: number; fileCount: number; quotaBytes: number }>('/admin/drive/cache-status'),
  clearCache: () => del<{ ok: true }>('/admin/drive/cache'),
};

// ---------------------------------------------------------------------------
// File uploads (gallery/portfolio cover images from the admin's own PC)
// ---------------------------------------------------------------------------

export const uploadsApi = {
  upload: async (file: File): Promise<{ url: string }> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_BASE}/admin/uploads`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(res.status, data?.error ?? `Upload fehlgeschlagen (${res.status})`, data?.error);
    }
    return data as { url: string };
  },
};

// ---------------------------------------------------------------------------
// Activity feed (admin-only "Aktivität" tab) — logs no visitor-identifying
// data (no IP, no user agent), just which file/gallery and when.
// ---------------------------------------------------------------------------

export const activityApi = {
  // Fire-and-forget: called right when a visitor clicks an actual download
  // button (not on every image request). Failures are silently ignored by
  // callers so a logging hiccup never blocks the download itself.
  logDownload: (payload: { gallery_id?: string | null; gallery_name: string; detail: string }) =>
    post<{ ok: true }>('/activity/downloads', payload),
};

export const adminActivityApi = {
  list: () => get<ActivityEvent[]>('/admin/activity'),
  clear: () => del<{ ok: true }>('/admin/activity'),
};
