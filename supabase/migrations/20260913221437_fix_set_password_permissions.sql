/*
# Fix set_gallery_password execution permissions

The function was inadvertently executable by the anon role.
This migration explicitly revokes execute from anon and PUBLIC,
leaving it executable only by authenticated users (admins).
*/

REVOKE EXECUTE ON FUNCTION set_gallery_password(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION set_gallery_password(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_gallery_password(uuid, text) TO authenticated;