/*
# Create KRAUSE GALLERY platform data

1. New Tables
- `galleries`: public gallery details, publication state, cover image, and optional Drive folder reference.
- `gallery_secrets`: private bcrypt-style password hashes for protected galleries; never exposed to the browser.
- `gallery_photos`: photo metadata and preview/original URLs belonging to a gallery.
- `portfolio_settings`: editable portfolio heading and description.
- `portfolio_images`: editable portfolio image collection with ordering.

2. Security
- Row Level Security is enabled on every table.
- Anonymous visitors can only read published galleries, their photos, and portfolio content.
- Authenticated users can manage platform content for the protected admin area.
- Gallery passwords are verified by a SECURITY DEFINER function using pgcrypto and are never selected by the client.

3. Notes
- Google Drive fields are stored as references for the future server-side OAuth connection and do not contain credentials.
- Demo rows are included so the customer portal is useful immediately.
*/

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS galleries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  date date NOT NULL,
  venue text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  cover_url text NOT NULL DEFAULT '',
  published boolean NOT NULL DEFAULT false,
  drive_folder_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gallery_secrets (
  gallery_id uuid PRIMARY KEY REFERENCES galleries(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gallery_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gallery_id uuid NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  preview_url text NOT NULL,
  original_url text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS portfolio_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  title text NOT NULL DEFAULT 'Ausgewählte Arbeiten',
  description text NOT NULL DEFAULT 'Ein Blick auf die Geschichten, die wir festhalten durften.',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS portfolio_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  image_url text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE galleries ENABLE ROW LEVEL SECURITY;
ALTER TABLE gallery_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE gallery_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_images ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view published galleries" ON galleries;
CREATE POLICY "Public can view published galleries" ON galleries FOR SELECT TO anon, authenticated USING (published = true);
DROP POLICY IF EXISTS "Admins can view all galleries" ON galleries;
CREATE POLICY "Admins can view all galleries" ON galleries FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins can insert galleries" ON galleries;
CREATE POLICY "Admins can insert galleries" ON galleries FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can update galleries" ON galleries;
CREATE POLICY "Admins can update galleries" ON galleries FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can delete galleries" ON galleries;
CREATE POLICY "Admins can delete galleries" ON galleries FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins can manage gallery secrets" ON gallery_secrets;
CREATE POLICY "Admins can manage gallery secrets" ON gallery_secrets FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins can insert gallery secrets" ON gallery_secrets;
CREATE POLICY "Admins can insert gallery secrets" ON gallery_secrets FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can update gallery secrets" ON gallery_secrets;
CREATE POLICY "Admins can update gallery secrets" ON gallery_secrets FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can delete gallery secrets" ON gallery_secrets;
CREATE POLICY "Admins can delete gallery secrets" ON gallery_secrets FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Public can view published photos" ON gallery_photos;
CREATE POLICY "Public can view published photos" ON gallery_photos FOR SELECT TO anon, authenticated USING (EXISTS (SELECT 1 FROM galleries WHERE galleries.id = gallery_photos.gallery_id AND galleries.published = true));
DROP POLICY IF EXISTS "Admins can view all photos" ON gallery_photos;
CREATE POLICY "Admins can view all photos" ON gallery_photos FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins can insert photos" ON gallery_photos;
CREATE POLICY "Admins can insert photos" ON gallery_photos FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can update photos" ON gallery_photos;
CREATE POLICY "Admins can update photos" ON gallery_photos FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can delete photos" ON gallery_photos;
CREATE POLICY "Admins can delete photos" ON gallery_photos FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Public can view portfolio settings" ON portfolio_settings;
CREATE POLICY "Public can view portfolio settings" ON portfolio_settings FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Admins can insert portfolio settings" ON portfolio_settings;
CREATE POLICY "Admins can insert portfolio settings" ON portfolio_settings FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can update portfolio settings" ON portfolio_settings;
CREATE POLICY "Admins can update portfolio settings" ON portfolio_settings FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can delete portfolio settings" ON portfolio_settings;
CREATE POLICY "Admins can delete portfolio settings" ON portfolio_settings FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Public can view portfolio images" ON portfolio_images;
CREATE POLICY "Public can view portfolio images" ON portfolio_images FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Admins can insert portfolio images" ON portfolio_images;
CREATE POLICY "Admins can insert portfolio images" ON portfolio_images FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can update portfolio images" ON portfolio_images;
CREATE POLICY "Admins can update portfolio images" ON portfolio_images FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can delete portfolio images" ON portfolio_images;
CREATE POLICY "Admins can delete portfolio images" ON portfolio_images FOR DELETE TO authenticated USING (true);

CREATE OR REPLACE FUNCTION verify_gallery_password(p_gallery_id uuid, p_password text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM gallery_secrets WHERE gallery_id = p_gallery_id AND extensions.crypt(p_password, password_hash) = password_hash);
$$;
REVOKE ALL ON FUNCTION verify_gallery_password(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION verify_gallery_password(uuid, text) TO anon, authenticated;

INSERT INTO portfolio_settings (id, title, description)
VALUES (1, 'Ausgewählte Arbeiten', 'Ausgewählte Arbeiten von krause.productions — echte Momente, ehrlich beobachtet.')
ON CONFLICT (id) DO NOTHING;
INSERT INTO galleries (id, name, date, venue, description, cover_url, published) VALUES
('11111111-1111-4111-8111-111111111111', 'KJAZZO', '2026-09-06', 'Theaterstübchen', 'Saisoneröffnung zwischen Bühnenlicht, Bewegung und diesen kurzen Momenten dazwischen.', 'https://images.pexels.com/photos/167514/pexels-photo-167514.jpeg?auto=compress&cs=tinysrgb&w=1200', true),
('22222222-2222-4222-8222-222222222222', 'Willow Festival', '2026-08-22', 'Uferpark Köln', 'Ein Sommertag voller Musik, Begegnungen und warmer Abendsonne.', 'https://images.pexels.com/photos/21176581/pexels-photo-21176581.jpeg?auto=compress&cs=tinysrgb&w=1200', true),
('33333333-3333-4333-8333-333333333333', 'Live Session', '2026-07-14', 'Studio N° 4', 'Intime Session, analoges Licht und vier Songs, die im Raum geblieben sind.', 'https://images.pexels.com/photos/8186275/pexels-photo-8186275.jpeg?auto=compress&cs=tinysrgb&w=1200', true)
ON CONFLICT (id) DO NOTHING;
INSERT INTO gallery_secrets (gallery_id, password_hash) VALUES ('11111111-1111-4111-8111-111111111111', extensions.crypt('1234', extensions.gen_salt('bf'))) ON CONFLICT (gallery_id) DO NOTHING;
INSERT INTO gallery_photos (gallery_id, title, preview_url, original_url, sort_order) VALUES
('11111111-1111-4111-8111-111111111111', 'Lichtwechsel', 'https://images.pexels.com/photos/167514/pexels-photo-167514.jpeg?auto=compress&cs=tinysrgb&w=900', 'https://images.pexels.com/photos/167514/pexels-photo-167514.jpeg?auto=compress&cs=tinysrgb&w=2400', 1),
('11111111-1111-4111-8111-111111111111', 'Backstage', 'https://images.pexels.com/photos/18685043/pexels-photo-18685043.jpeg?auto=compress&cs=tinysrgb&w=900', 'https://images.pexels.com/photos/18685043/pexels-photo-18685043.jpeg?auto=compress&cs=tinysrgb&w=2400', 2),
('11111111-1111-4111-8111-111111111111', 'Auftritt', 'https://images.pexels.com/photos/1613240/pexels-photo-1613240.jpeg?auto=compress&cs=tinysrgb&w=900', 'https://images.pexels.com/photos/1613240/pexels-photo-1613240.jpeg?auto=compress&cs=tinysrgb&w=2400', 3),
('22222222-2222-4222-8222-222222222222', 'Golden hour', 'https://images.pexels.com/photos/21176581/pexels-photo-21176581.jpeg?auto=compress&cs=tinysrgb&w=900', 'https://images.pexels.com/photos/21176581/pexels-photo-21176581.jpeg?auto=compress&cs=tinysrgb&w=2400', 1),
('22222222-2222-4222-8222-222222222222', 'Zusammen', 'https://images.pexels.com/photos/27490972/pexels-photo-27490972.jpeg?auto=compress&cs=tinysrgb&w=900', 'https://images.pexels.com/photos/27490972/pexels-photo-27490972.jpeg?auto=compress&cs=tinysrgb&w=2400', 2),
('33333333-3333-4333-8333-333333333333', 'On stage', 'https://images.pexels.com/photos/8186275/pexels-photo-8186275.jpeg?auto=compress&cs=tinysrgb&w=900', 'https://images.pexels.com/photos/8186275/pexels-photo-8186275.jpeg?auto=compress&cs=tinysrgb&w=2400', 1),
('33333333-3333-4333-8333-333333333333', 'Quiet sound', 'https://images.pexels.com/photos/7715346/pexels-photo-7715346.jpeg?auto=compress&cs=tinysrgb&w=900', 'https://images.pexels.com/photos/7715346/pexels-photo-7715346.jpeg?auto=compress&cs=tinysrgb&w=2400', 2)
ON CONFLICT DO NOTHING;
INSERT INTO portfolio_images (title, description, image_url, sort_order) VALUES
('Live & Licht', 'Momente aus Musik und Bühne.', 'https://images.pexels.com/photos/7715347/pexels-photo-7715347.jpeg?auto=compress&cs=tinysrgb&w=1200', 1),
('Zwischen den Takten', 'Die leisen Bilder vor dem Applaus.', 'https://images.pexels.com/photos/18685043/pexels-photo-18685043.jpeg?auto=compress&cs=tinysrgb&w=900', 2),
('Sommergeschichten', 'Reportage, die sich nach Sommer anfühlt.', 'https://images.pexels.com/photos/21176581/pexels-photo-21176581.jpeg?auto=compress&cs=tinysrgb&w=900', 3)
ON CONFLICT DO NOTHING;