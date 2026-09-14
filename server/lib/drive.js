import { db } from '../db.js';
import { env } from '../env.js';

function getTokenRow() {
  return db.prepare('SELECT * FROM drive_tokens WHERE id = 1').get();
}

export function driveConnected() {
  return !!getTokenRow();
}

export function disconnectDrive() {
  db.prepare('DELETE FROM drive_tokens WHERE id = 1').run();
}

export function saveTokens(tokens) {
  const expiresAt = new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString();
  const now = new Date().toISOString();
  const existing = getTokenRow();
  db.prepare(
    `INSERT INTO drive_tokens (id, access_token, refresh_token, expires_at, created_at, updated_at)
     VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET access_token = excluded.access_token,
       refresh_token = COALESCE(excluded.refresh_token, drive_tokens.refresh_token),
       expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
  ).run(tokens.access_token, tokens.refresh_token ?? existing?.refresh_token ?? null, expiresAt, now, now);
}

// Returns a valid access token, refreshing it first if it's about to expire.
// Mirrors the previous Supabase edge function's getValidAccessToken().
export async function getValidAccessToken() {
  const row = getTokenRow();
  if (!row) return null;

  const expiresAt = new Date(row.expires_at).getTime();
  if (expiresAt - Date.now() < 5 * 60 * 1000) {
    if (!row.refresh_token || !env.googleClientId || !env.googleClientSecret) return null;
    const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.googleClientId,
        client_secret: env.googleClientSecret,
        refresh_token: row.refresh_token,
        grant_type: 'refresh_token',
      }),
    });
    if (!refreshRes.ok) return null;
    const refreshed = await refreshRes.json();
    saveTokens({ ...refreshed, refresh_token: row.refresh_token });
    return refreshed.access_token;
  }

  return row.access_token;
}
