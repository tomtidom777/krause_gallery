/*
# Add site settings and gallery share links

1. New Tables
- `site_settings`: Single-row table (id=1) storing customizable homepage text — title, subtitle, description, and contact info.
- `gallery_links`: Shareable direct links to individual galleries. Each link has a unique slug/token so customers can access a specific gallery directly.

2. Security
- `site_settings`: Readable by everyone (anon + authenticated) since it's public homepage content. Only authenticated admins can write.
- `gallery_links`: Readable by everyone (anon + authenticated) so customers can use the link. Only authenticated admins can create/update/delete.

3. Notes
- `site_settings` uses a CHECK constraint to ensure only one row (id=1).
- `gallery_links` has a unique constraint on `gallery_id` (one link per gallery).
*/

CREATE TABLE IF NOT EXISTS site_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  hero_title text NOT NULL DEFAULT 'Galerien',
  hero_subtitle text NOT NULL DEFAULT 'Alle veröffentlichten Aufträge — zum Ansehen und Herunterladen.',
  about_title text NOT NULL DEFAULT 'Kontakt',
  about_subtitle text NOT NULL DEFAULT 'Fragen, Buchungen oder Anfragen — melde dich jederzeit.',
  about_instagram text NOT NULL DEFAULT 'https://instagram.com/krause.produkctions',
  about_email text NOT NULL DEFAULT 'tom.krause.email@gmx.de',
  about_phone text NOT NULL DEFAULT '+4917630151913',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read site settings" ON site_settings;
CREATE POLICY "Anyone can read site settings" ON site_settings FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Admins can insert site settings" ON site_settings;
CREATE POLICY "Admins can insert site settings" ON site_settings FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can update site settings" ON site_settings;
CREATE POLICY "Admins can update site settings" ON site_settings FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can delete site settings" ON site_settings;
CREATE POLICY "Admins can delete site settings" ON site_settings FOR DELETE
  TO authenticated USING (true);

-- Seed default row
INSERT INTO site_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS gallery_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gallery_id uuid NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE gallery_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read gallery links" ON gallery_links;
CREATE POLICY "Anyone can read gallery links" ON gallery_links FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Admins can insert gallery links" ON gallery_links;
CREATE POLICY "Admins can insert gallery links" ON gallery_links FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can update gallery links" ON gallery_links;
CREATE POLICY "Admins can update gallery links" ON gallery_links FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can delete gallery links" ON gallery_links;
CREATE POLICY "Admins can delete gallery links" ON gallery_links FOR DELETE
  TO authenticated USING (true);

CREATE UNIQUE INDEX IF NOT EXISTS gallery_links_gallery_id_idx ON gallery_links (gallery_id);