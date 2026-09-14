import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(currentDir, 'db', 'schema.sql');

export const db = new Database(env.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(fs.readFileSync(schemaPath, 'utf8'));

// Seed the singleton settings rows so the app has sane defaults on first run.
// (No demo galleries/photos are seeded — a fresh deployment starts empty.)
const now = new Date().toISOString();

db.prepare(
  `INSERT INTO portfolio_settings (id, title, description, updated_at)
   VALUES (1, 'Ausgewählte Arbeiten', 'Ausgewählte Arbeiten von krause.productions — echte Momente, ehrlich beobachtet.', ?)
   ON CONFLICT (id) DO NOTHING`,
).run(now);

db.prepare(
  `INSERT INTO site_settings (id, hero_title, hero_subtitle, about_title, about_subtitle, about_instagram, about_email, about_phone, updated_at)
   VALUES (1, 'Galerien', 'Alle veröffentlichten Aufträge — zum Ansehen und Herunterladen.', 'Kontakt', 'Fragen, Buchungen oder Anfragen — melde dich jederzeit.', 'https://instagram.com/krause.produkctions', 'tom.krause.email@gmx.de', '+4917630151913', ?)
   ON CONFLICT (id) DO NOTHING`,
).run(now);
