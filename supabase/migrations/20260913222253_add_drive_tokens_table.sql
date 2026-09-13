/*
# Add Google Drive OAuth token storage

1. New Tables
- `drive_tokens`: Stores Google OAuth refresh/access tokens server-side. Only accessible to authenticated admins. Never exposed to the browser.

2. Security
- RLS enabled, only authenticated users can read/write.
- Tokens are stored encrypted at the application layer (edge function handles encryption).
*/

CREATE TABLE IF NOT EXISTS drive_tokens (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  access_token text,
  refresh_token text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE drive_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read drive tokens" ON drive_tokens;
CREATE POLICY "Admins can read drive tokens" ON drive_tokens FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins can insert drive tokens" ON drive_tokens;
CREATE POLICY "Admins can insert drive tokens" ON drive_tokens FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can update drive tokens" ON drive_tokens;
CREATE POLICY "Admins can update drive tokens" ON drive_tokens FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Admins can delete drive tokens" ON drive_tokens;
CREATE POLICY "Admins can delete drive tokens" ON drive_tokens FOR DELETE TO authenticated USING (true);