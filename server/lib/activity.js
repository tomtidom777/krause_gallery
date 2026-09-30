import crypto from 'node:crypto';
import { db } from '../db.js';

const MAX_DETAIL_LEN = 200;
const MAX_NAME_LEN = 200;
const MAX_VISITOR_NAME_LEN = 80;

// A personal-site activity feed only needs recent history, not a permanent
// audit trail -- keep the table from growing forever.
const KEEP_ROWS = 500;

export function logActivity(type, { galleryId = null, galleryName = '', detail = '', visitorName = '' } = {}) {
  db.prepare(
    `INSERT INTO activity_log (id, type, gallery_id, gallery_name, detail, visitor_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    type,
    galleryId,
    String(galleryName).slice(0, MAX_NAME_LEN),
    String(detail).slice(0, MAX_DETAIL_LEN),
    // `visitorName` arrives as JSON `null` (not `undefined`) when a
    // downloader skips the name prompt, so the `= ''` default above never
    // applies -- `?? ''` catches that explicitly instead of stringifying
    // null into the literal text "null".
    String(visitorName ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, MAX_VISITOR_NAME_LEN),
    new Date().toISOString(),
  );
  db.prepare(
    `DELETE FROM activity_log WHERE id NOT IN (SELECT id FROM activity_log ORDER BY created_at DESC LIMIT ?)`,
  ).run(KEEP_ROWS);
}
