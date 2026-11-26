import express from 'express';
import {
  checkAdminCredentials,
  clearAdminCookie,
  isAdminRequest,
  setAdminCookie,
  signAdminToken,
} from '../auth.js';
import { clientKey, loginLimiter, tooManyAttempts } from '../lib/rateLimit.js';

export const authRouter = express.Router();

authRouter.post('/login', (req, res) => {
  const key = clientKey(req);
  const wait = loginLimiter.blockedFor(key);
  if (wait > 0) return tooManyAttempts(res, wait);
  const { username, password } = req.body ?? {};
  if (!checkAdminCredentials(username, password)) {
    loginLimiter.fail(key);
    return res.status(401).json({ error: 'E-Mail/Benutzername oder Passwort ist falsch.' });
  }
  loginLimiter.succeed(key);
  const token = signAdminToken();
  setAdminCookie(req, res, token);
  res.json({ ok: true });
});

authRouter.post('/logout', (req, res) => {
  clearAdminCookie(req, res);
  res.json({ ok: true });
});

authRouter.get('/session', (req, res) => {
  res.json({ authenticated: isAdminRequest(req) });
});
