import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { env } from '../env.js';
import { requireAdmin } from '../auth.js';

const ALLOWED_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.uploadsDir),
  filename: (_req, file, cb) => {
    const ext = ALLOWED_TYPES[file.mimetype] ?? path.extname(file.originalname) ?? '';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_TYPES[file.mimetype]) {
      cb(new Error('Nur JPG, PNG, WEBP oder GIF sind erlaubt.'));
      return;
    }
    cb(null, true);
  },
});

export const adminUploadsRouter = express.Router();
adminUploadsRouter.use(requireAdmin);

adminUploadsRouter.post('/uploads', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const message = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? 'Datei ist zu groß (maximal 100 MB).'
        : err.message || 'Upload fehlgeschlagen.';
      return res.status(400).json({ error: message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Keine Datei erhalten.' });
    }
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  });
});
