/*
# Add secure gallery password mutation

1. Changes
- Adds `set_gallery_password` for authenticated administrators to create, replace, or remove a gallery password.
- The browser sends the password only to the database function; only a salted hash is stored.

2. Security
- The function is SECURITY DEFINER with a fixed search path.
- Anonymous users cannot execute it.
- An empty password removes protection.
*/

CREATE OR REPLACE FUNCTION set_gallery_password(p_gallery_id uuid, p_password text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authentication required';
  END IF;

  IF length(p_password) = 0 THEN
    DELETE FROM gallery_secrets WHERE gallery_id = p_gallery_id;
  ELSE
    INSERT INTO gallery_secrets (gallery_id, password_hash)
    VALUES (p_gallery_id, extensions.crypt(p_password, extensions.gen_salt('bf')))
    ON CONFLICT (gallery_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now();
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION set_gallery_password(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_gallery_password(uuid, text) TO authenticated;