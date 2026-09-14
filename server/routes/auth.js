import express from 'express';
import {
  checkAdminCredentials,
  clearAdminCookie,
  isAdminRequest,
  setAdminCookie,
  signAdminToken,
} from '../auth.js';

export const authRouter = express.Router();

authRouter.post('/login', (req, res) => {
  const { username, password } = req.body ?? {};
  if (!checkAdminCredentials(username, password)) {
    return res.status(401).json({ error: 'E-Mail/Benutzername oder Passwort ist falsch.' });
  }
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
