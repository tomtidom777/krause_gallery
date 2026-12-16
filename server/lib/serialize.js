// Shared row -> JSON mapping helpers. SQLite has no native boolean type, so
// `published`/flags are stored as 0/1 and converted to real booleans here.

function parseJson(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function mapGallery(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    date: row.date,
    venue: row.venue,
    description: row.description,
    cover_url: row.cover_url,
    published: !!row.published,
    unlisted: !!row.unlisted,
    drive_folder_id: row.drive_folder_id,
    media_folder: row.media_folder ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    protected: !!row.is_protected,
    // Only present on rows fetched via the admin-only ADMIN_GALLERY_SELECT
    // (server/routes/galleries.js) -- undefined on every public query, so
    // this always maps to null there rather than ever leaking a password.
    password: row.password_plain ?? null,
    // Whether an empty cover_url falls back to the generated name/venue/year
    // banner (true, default) or to the gallery's own first photo (false).
    auto_cover_banner: row.auto_cover_banner === undefined ? true : !!row.auto_cover_banner,
    // What should actually be rendered as this gallery's cover: cover_url
    // itself when set, else its first photo when the banner is turned off,
    // else '' (frontend falls back to CoverBanner). Computed here rather
    // than persisted, so it always reflects the gallery's current photos.
    display_cover_url:
      row.cover_url || (row.auto_cover_banner === 0 ? row.first_photo_url ?? '' : '') || '',
    // Optional "gültig bis" date (YYYY-MM-DD, inclusive) -- past it, the
    // gallery disappears from every public endpoint (410 "expired").
    expires_at: row.expires_at ?? null,
    sort_order: row.sort_order ?? 0,
    // Cover crop: the uncropped original + editor settings ('' / null for
    // an uncropped cover), so the admin can re-open the crop later.
    cover_source_url: row.cover_source_url ?? '',
    cover_crop: parseJson(row.cover_crop),
    photo_count: row.photo_count ?? undefined,
    share_token: row.share_token ?? undefined,
  };
}

export function mapPhoto(row) {
  if (!row) return null;
  return {
    id: row.id,
    gallery_id: row.gallery_id,
    title: row.title,
    preview_url: row.preview_url,
    original_url: row.original_url,
    sort_order: row.sort_order,
    media_type: row.media_type,
    video_url: row.video_url,
    watermark_enabled: !!row.watermark_enabled,
    drive_synced: !!row.drive_file_id,
    section_id: row.section_id ?? null,
    created_at: row.created_at,
  };
}

export function mapGalleryDriveFolder(row) {
  if (!row) return null;
  return {
    id: row.id,
    gallery_id: row.gallery_id,
    folder_id: row.folder_id,
    folder_name: row.folder_name,
    section_id: row.section_id ?? null,
    last_synced_at: row.last_synced_at,
    created_at: row.created_at,
  };
}

export function mapGallerySection(row) {
  if (!row) return null;
  return {
    id: row.id,
    gallery_id: row.gallery_id,
    name: row.name,
    sort_order: row.sort_order,
    created_at: row.created_at,
  };
}

export function mapPortfolioImage(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    image_url: row.image_url,
    sort_order: row.sort_order,
    media_type: row.media_type,
    video_url: row.video_url,
    watermark_enabled: !!row.watermark_enabled,
    folder_id: row.folder_id ?? null,
    caption: row.caption ?? '',
    created_at: row.created_at,
  };
}

export function mapPortfolioFolder(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, sort_order: row.sort_order };
}

export function mapPortfolioSettings(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
  };
}

export function mapSiteSettings(row) {
  if (!row) return null;
  return {
    id: row.id,
    hero_title: row.hero_title,
    hero_subtitle: row.hero_subtitle,
    about_title: row.about_title,
    about_subtitle: row.about_subtitle,
    about_instagram: row.about_instagram,
    about_email: row.about_email,
    about_phone: row.about_phone,
    about_whatsapp: row.about_whatsapp ?? '',
    home_name: row.home_name ?? '',
    home_location: row.home_location ?? '',
    home_tagline: row.home_tagline ?? '',
    permalink_base_url: row.permalink_base_url ?? '',
    watermark_mode: row.watermark_mode ?? 'none',
    watermark_text: row.watermark_text ?? '',
    watermark_image_url: row.watermark_image_url ?? '',
    watermark_opacity: row.watermark_opacity ?? 0.5,
    watermark_position: row.watermark_position ?? 'bottom-right',
    watermark_size: row.watermark_size ?? 15,
    drive_cache_quota_mb: row.drive_cache_quota_mb ?? 5120,
    impressum_text: row.impressum_text ?? '',
    favicon_url: row.favicon_url ?? '',
    logo_url: row.logo_url ?? '',
    datenschutz_text: row.datenschutz_text ?? '',
    site_title: row.site_title ?? '',
    updated_at: row.updated_at,
  };
}

export function mapActivity(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    gallery_id: row.gallery_id,
    gallery_name: row.gallery_name,
    detail: row.detail,
    created_at: row.created_at,
  };
}
