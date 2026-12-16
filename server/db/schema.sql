-- KRAUSE Gallery — SQLite schema
-- Mirrors the previous Supabase/Postgres schema (see git history under supabase/migrations)
-- but adapted for SQLite: uuid -> TEXT, boolean -> INTEGER (0/1), timestamptz -> TEXT (ISO 8601).

CREATE TABLE IF NOT EXISTS galleries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  date TEXT NOT NULL,
  venue TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  unlisted INTEGER NOT NULL DEFAULT 0,
  drive_folder_id TEXT,
  media_folder TEXT,
  -- When 1 (default) and cover_url is empty, the site shows the
  -- auto-generated name/venue/year gradient banner (CoverBanner.tsx). When
  -- turned off in the admin, the gallery's first photo is used as its
  -- display cover instead (see first_photo_url in galleries.js's
  -- GALLERY_SELECT / ADMIN_GALLERY_SELECT).
  auto_cover_banner INTEGER NOT NULL DEFAULT 1,
  -- Manual position in the admin list and the public overview (ascending;
  -- set by drag & drop or "nach Erstellungsdatum sortieren" in the admin).
  sort_order INTEGER NOT NULL DEFAULT 0,
  -- Cover cropping (CoverCropEditor.tsx): cover_url is the rendered 4:5
  -- crop; cover_source_url the uncropped original it was cut from, and
  -- cover_crop the editor settings (JSON), so "Zuschneiden & bearbeiten"
  -- can reopen exactly where it left off. Both empty for an uncropped cover.
  cover_source_url TEXT NOT NULL DEFAULT '',
  cover_crop TEXT,
  -- Optional "gültig bis" date (YYYY-MM-DD, inclusive, Europe/Berlin). Past
  -- it, the gallery is gone from every public endpoint (410 "expired").
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery_secrets (
  gallery_id TEXT PRIMARY KEY REFERENCES galleries(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  -- Kept in plain text (alongside the bcrypt hash used to actually verify
  -- a visitor's entry) purely so the admin can look a gallery's share
  -- password back up later -- this is a lightweight client-facing access
  -- code, not an account credential, so recoverability matters more here
  -- than for e.g. ADMIN_PASSWORD, which stays hash-only/non-recoverable.
  password_plain TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery_photos (
  id TEXT PRIMARY KEY,
  gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  preview_url TEXT NOT NULL,
  original_url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  media_type TEXT NOT NULL DEFAULT 'photo',
  video_url TEXT,
  watermark_enabled INTEGER NOT NULL DEFAULT 0,
  drive_file_id TEXT,
  drive_folder_ref_id TEXT REFERENCES gallery_drive_folders(id) ON DELETE SET NULL,
  -- Capture time (EXIF DateTimeOriginal / Drive imageMediaMetadata.time),
  -- filled lazily by "Nach Aufnahmezeit sortieren" (server/lib/captureTime.js).
  taken_at TEXT,
  -- Optional folder ("Ordner") inside the gallery, see gallery_sections.
  -- NULL = not in any folder. Cleared by hand when a folder is deleted.
  section_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gallery_photos_gallery ON gallery_photos(gallery_id);

-- Optional folders ("Ordner") inside one gallery, e.g. "Trauung", "Feier",
-- "Videos". A gallery without any rows here simply shows all its photos as
-- before; with folders, visitors get folder tabs above the grid.
CREATE TABLE IF NOT EXISTS gallery_sections (
  id TEXT PRIMARY KEY,
  gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gallery_sections_gallery ON gallery_sections(gallery_id);

-- A gallery can mirror several Google Drive folders at once (each tracked
-- separately, each individually unlinkable). Superseded galleries.drive_folder_id
-- (kept only for backward compatibility, migrated forward in server/db.js).
CREATE TABLE IF NOT EXISTS gallery_drive_folders (
  id TEXT PRIMARY KEY,
  gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL,
  folder_name TEXT NOT NULL DEFAULT '',
  -- Gallery folder (gallery_sections) new files from this Drive folder land in.
  section_id TEXT,
  last_synced_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gallery_drive_folders_gallery ON gallery_drive_folders(gallery_id);

CREATE TABLE IF NOT EXISTS portfolio_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  title TEXT NOT NULL DEFAULT 'Ausgewählte Arbeiten',
  description TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portfolio_images (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  media_type TEXT NOT NULL DEFAULT 'photo',
  video_url TEXT,
  watermark_enabled INTEGER NOT NULL DEFAULT 0,
  -- Optional portfolio folder (portfolio_folders.id); NULL = "Ohne Ordner".
  folder_id TEXT,
  -- Public caption shown under the image (who / where). `title` stays the
  -- internal name (often the file name) and is never shown to visitors.
  caption TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- Optional folders in the portfolio ("Video", "Konzerte", ...), shown as a
-- tab bar above the public portfolio grid.
CREATE TABLE IF NOT EXISTS portfolio_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  hero_title TEXT NOT NULL DEFAULT 'Galerien',
  hero_subtitle TEXT NOT NULL DEFAULT 'Alle veröffentlichten Aufträge — zum Ansehen und Herunterladen.',
  about_title TEXT NOT NULL DEFAULT 'Kontakt',
  about_subtitle TEXT NOT NULL DEFAULT 'Fragen, Buchungen oder Anfragen — melde dich jederzeit.',
  about_instagram TEXT NOT NULL DEFAULT '',
  about_email TEXT NOT NULL DEFAULT '',
  about_phone TEXT NOT NULL DEFAULT '',
  about_whatsapp TEXT NOT NULL DEFAULT '',
  home_name TEXT NOT NULL DEFAULT '',
  home_location TEXT NOT NULL DEFAULT '',
  home_tagline TEXT NOT NULL DEFAULT '',
  permalink_base_url TEXT NOT NULL DEFAULT '',
  watermark_mode TEXT NOT NULL DEFAULT 'none',
  watermark_text TEXT NOT NULL DEFAULT '',
  watermark_image_url TEXT NOT NULL DEFAULT '',
  watermark_opacity REAL NOT NULL DEFAULT 0.5,
  watermark_position TEXT NOT NULL DEFAULT 'bottom-right',
  watermark_size REAL NOT NULL DEFAULT 15,
  drive_cache_quota_mb INTEGER NOT NULL DEFAULT 5120,
  impressum_text TEXT NOT NULL DEFAULT '',
  favicon_url TEXT NOT NULL DEFAULT '',
  datenschutz_text TEXT NOT NULL DEFAULT '',
  site_title TEXT NOT NULL DEFAULT 'KRAUSE Gallery — krause.productions',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery_links (
  id TEXT PRIMARY KEY,
  gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gallery_links_gallery ON gallery_links(gallery_id);

CREATE TABLE IF NOT EXISTS drive_tokens (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Lightweight activity feed for the admin ("Aktivität" tab, AdminActivity.tsx)
-- -- deliberately stores no visitor-identifying data (no IP, no user agent,
-- no cookies/session id), just what happened, on which gallery, and when.
-- gallery_id has no foreign key/cascade on purpose: a deleted gallery's past
-- activity should stay readable, so gallery_name is denormalized here too.
CREATE TABLE IF NOT EXISTS activity_log (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL, -- 'download' | 'gallery_unlock'
  gallery_id TEXT,
  gallery_name TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_log_created_at ON activity_log(created_at);
