// Uses Node's built-in SQLite module (available since Node 22.5, no native
// compilation required) instead of better-sqlite3 — avoids needing Python /
// a C++ toolchain on every machine this app is installed on (in particular
// on Windows, where a missing/broken Python setup is the #1 cause of
// "npm install" failing for native SQLite bindings).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { backupDatabaseIfExists } from './lib/backup.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(currentDir, 'db', 'schema.sql');

// Safety net: copy the existing DB file (if any) before schema.sql / the
// migrations below touch it, so a bad deploy can be rolled back by hand
// (data/backups/gallery-<timestamp>-<uuid>.db).
backupDatabaseIfExists();

export const db = new DatabaseSync(env.dbPath);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(fs.readFileSync(schemaPath, 'utf8'));

// Lightweight column migrations: schema.sql only CREATEs tables, so columns
// added after a database already exists need to be ALTERed in here. Each
// entry is idempotent (checked against PRAGMA table_info before applying).
function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  const exists = columns.some((c) => c.name === column);
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('galleries', 'unlisted', "INTEGER NOT NULL DEFAULT 0");
ensureColumn('galleries', 'media_folder', 'TEXT');
ensureColumn('site_settings', 'permalink_base_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'watermark_mode', "TEXT NOT NULL DEFAULT 'none'");
ensureColumn('site_settings', 'watermark_text', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'watermark_image_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'watermark_opacity', "REAL NOT NULL DEFAULT 0.5");
ensureColumn('site_settings', 'watermark_position', "TEXT NOT NULL DEFAULT 'bottom-right'");
ensureColumn('site_settings', 'watermark_size', "REAL NOT NULL DEFAULT 15");
ensureColumn('site_settings', 'drive_cache_quota_mb', "INTEGER NOT NULL DEFAULT 5120");
ensureColumn('site_settings', 'impressum_text', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'about_whatsapp', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'home_name', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'home_location', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'home_tagline', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'favicon_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('portfolio_images', 'watermark_enabled', "INTEGER NOT NULL DEFAULT 0");
ensureColumn('gallery_photos', 'watermark_enabled', "INTEGER NOT NULL DEFAULT 0");

// Seed the singleton settings rows so the app has sane defaults on first run.
// (No demo galleries/photos are seeded — a fresh deployment starts empty.)
const now = new Date().toISOString();

db.prepare(
  `INSERT INTO portfolio_settings (id, title, description, updated_at)
   VALUES (1, 'Ausgewählte Arbeiten', 'Ausgewählte Arbeiten von krause.productions — echte Momente, ehrlich beobachtet.', ?)
   ON CONFLICT (id) DO NOTHING`,
).run(now);

db.prepare(
  `INSERT INTO site_settings (id, hero_title, hero_subtitle, about_title, about_subtitle, about_instagram, about_email, about_phone, home_name, home_location, home_tagline, favicon_url, updated_at)
   VALUES (1, 'Galerien', 'Alle veröffentlichten Aufträge — zum Ansehen und Herunterladen.', 'Kontakt', 'Fragen, Buchungen oder Anfragen — melde dich jederzeit.', 'https://instagram.com/krause.productions', 'tom.krause.email@gmx.de', '+4917630151913', 'Tom Krause', 'Kassel, Germany', '📷 Photo & 🎥 Video\n🎵 Concerts | Events | More\n📍 Based in Kassel', '/assets/images/favicon-kp.png', ?)
   ON CONFLICT (id) DO NOTHING`,
).run(now);

// Backfills the shipped k/p logo as the favicon for databases that already
// migrated past this column before it had a real default (ensureColumn
// above only adds it with an empty string) — never overwrites a favicon an
// admin already picked.
db.prepare(`UPDATE site_settings SET favicon_url = '/assets/images/favicon-kp.png' WHERE id = 1 AND favicon_url = ''`).run();

// One-time placeholder Impressum template (§5 TMG / §18 MStV) — only fills
// it in while the field is still empty, so it never overwrites text an
// admin already entered. Placeholders in CAPS to make them easy to find
// and replace in Admin -> Startseite -> Impressum.
const IMPRESSUM_TEMPLATE = `Angaben gemäß § 5 TMG

VOR- UND NACHNAME
STRASSE UND HAUSNUMMER
PLZ UND ORT

Kontakt
Telefon: TELEFONNUMMER
E-Mail: E-MAIL-ADRESSE

Umsatzsteuer-ID
Umsatzsteuer-Identifikationsnummer gemäß § 27a Umsatzsteuergesetz:
USTID-NUMMER
(Diese Zeile entfernen, falls keine USt-IdNr. vorhanden ist bzw. die Kleinunternehmerregelung nach § 19 UStG gilt.)

Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV
VOR- UND NACHNAME
STRASSE UND HAUSNUMMER
PLZ UND ORT

EU-Streitschlichtung
Die Europäische Kommission stellt eine Plattform zur Online-Streitbeilegung (OS) bereit: https://ec.europa.eu/consumers/odr/

Verbraucherstreitbeilegung
Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.`;

db.prepare(`UPDATE site_settings SET impressum_text = ? WHERE id = 1 AND impressum_text = ''`).run(
  IMPRESSUM_TEMPLATE,
);
