import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from './env.js';

export const ADMIN_COOKIE = 'krause_admin_session';

export function timingSafeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) {
    // Still run a comparison of equal length to avoid leaking length via timing.
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function checkAdminCredentials(username, password) {
  return (
    timingSafeEqual(username || '', env.adminUsername) &&
    timingSafeEqual(password || '', env.adminPassword)
  );
}

export function signAdminToken() {
  return jwt.sign({ role: 'admin' }, env.sessionSecret, { expiresIn: '30d' });
}

function isSecureRequest(req) {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  return typeof proto === 'string' && proto.split(',')[0].trim() === 'https';
}

export function setAdminCookie(req, res, token) {
  res.cookie(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAdminCookie(req, res) {
  res.clearCookie(ADMIN_COOKIE, { path: '/' });
}

export function isAdminRequest(req) {
  const token = req.cookies?.[ADMIN_COOKIE];
  if (!token) return false;
  try {
    const payload = jwt.verify(token, env.sessionSecret);
    return payload?.role === 'admin';
  } catch {
    return false;
  }
}

export function requireAdmin(req, res, next) {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Nicht angemeldet.' });
  }
  next();
}
