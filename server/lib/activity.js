import crypto from 'node:crypto';
import { db } from '../db.js';

const MAX_DETAIL_LEN = 200;
const MAX_NAME_LEN = 200;

// A personal-site activity feed only needs recent history, not a permanent
// audit trail -- keep the table from growing forever.
const KEEP_ROWS = 500;

export function logActivity(type, { galleryId = null, galleryName = '', detail = '', maxDetailLen = MAX_DETAIL_LEN } = {}) {
  db.prepare(
    `INSERT INTO activity_log (id, type, gallery_id, gallery_name, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    type,
    galleryId,
    String(galleryName).slice(0, MAX_NAME_LEN),
    String(detail).slice(0, maxDetailLen),
    new Date().toISOString(),
  );
  db.prepare(
    `DELETE FROM activity_log WHERE id NOT IN (SELECT id FROM activity_log ORDER BY created_at DESC LIMIT ?)`,
  ).run(KEEP_ROWS);
}
