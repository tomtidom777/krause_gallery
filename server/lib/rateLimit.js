// Tiny in-memory brute-force guard for the two password checks this app
// has: the admin login (POST /api/admin/login) and a gallery's password
// unlock (POST /api/galleries/:id/unlock) -- the latter also accepts
// ADMIN_PASSWORD as a master key, so without a limit there it doubled as an
// unthrottled way to guess the admin password.
//
// Only *failed* attempts count. After `maxFailures` failures from one IP
// within `windowMs`, further attempts from that IP are refused (429) until
// the window has passed -- even with the right password, so guessing can't
// just continue and "notice" the success. A successful attempt clears that
// IP's counter.
//
// In-memory on purpose (single container, no Redis): a restart resets the
// counters, which is fine for this purpose. Needs the real client IP, i.e.
// Express's `trust proxy` set correctly behind a reverse proxy
// (server/app.js) -- otherwise every visitor shares the proxy's IP and one
// person's typos would lock out everyone.

export function createFailureLimiter({ maxFailures, windowMs }) {
  const entries = new Map(); // key -> { count, resetAt }

  function current(key) {
    const entry = entries.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.resetAt) {
      entries.delete(key);
      return null;
    }
    return entry;
  }

  // Opportunistic cleanup so the map can't grow without bound.
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of entries) if (now >= entry.resetAt) entries.delete(key);
  }, 60_000).unref();

  return {
    /** Seconds until this key may try again, or 0 if it isn't blocked. */
    blockedFor(key) {
      const entry = current(key);
      if (!entry || entry.count < maxFailures) return 0;
      return Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000));
    },
    fail(key) {
      const entry = current(key);
      if (entry) entry.count += 1;
      else entries.set(key, { count: 1, resetAt: Date.now() + windowMs });
    },
    succeed(key) {
      entries.delete(key);
    },
    reset() {
      entries.clear();
    },
  };
}

export function clientKey(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function tooManyAttempts(res, seconds) {
  const minutes = Math.ceil(seconds / 60);
  res.set('Retry-After', String(seconds));
  return res.status(429).json({
    error: `Zu viele Fehlversuche. Bitte in ${minutes} Minute${minutes === 1 ? '' : 'n'} erneut versuchen.`,
    code: 'too_many_attempts',
  });
}

// 10 wrong admin logins / 15 min per IP; 20 wrong gallery passwords / 15 min
// per IP (shared across all galleries, since the master key works on all).
export const loginLimiter = createFailureLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });
export const unlockLimiter = createFailureLimiter({ maxFailures: 20, windowMs: 15 * 60 * 1000 });
