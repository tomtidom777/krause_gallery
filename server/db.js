// Uses Node's built-in SQLite module (available since Node 22.5, no native
// compilation required) instead of better-sqlite3 — avoids needing Python /
// a C++ toolchain on every machine this app is installed on (in particular
// on Windows, where a missing/broken Python setup is the #1 cause of
// "npm install" failing for native SQLite bindings).
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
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
ensureColumn('site_settings', 'datenschutz_text', "TEXT NOT NULL DEFAULT ''");
ensureColumn('site_settings', 'site_title', "TEXT NOT NULL DEFAULT 'KRAUSE Gallery — krause.productions'");
ensureColumn('portfolio_images', 'watermark_enabled', "INTEGER NOT NULL DEFAULT 0");
ensureColumn('portfolio_images', 'folder_id', 'TEXT');
ensureColumn('portfolio_images', 'caption', "TEXT NOT NULL DEFAULT ''");
ensureColumn('gallery_photos', 'watermark_enabled', "INTEGER NOT NULL DEFAULT 0");
ensureColumn('gallery_photos', 'drive_file_id', 'TEXT');
ensureColumn('gallery_photos', 'drive_folder_ref_id', 'TEXT');
ensureColumn('gallery_secrets', 'password_plain', 'TEXT');
ensureColumn('galleries', 'auto_cover_banner', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('site_settings', 'logo_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('galleries', 'expires_at', 'TEXT');
ensureColumn('gallery_photos', 'taken_at', 'TEXT');
ensureColumn('gallery_photos', 'section_id', 'TEXT');
ensureColumn('gallery_drive_folders', 'section_id', 'TEXT');
ensureColumn('galleries', 'cover_source_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('galleries', 'cover_crop', 'TEXT');

// Manual gallery order. On first boot after upgrading, seed it from the
// order the lists used before (event date, newest first), so nothing visibly
// moves until the admin reorders.
{
  const hadSortOrder = db.prepare('PRAGMA table_info(galleries)').all().some((c) => c.name === 'sort_order');
  ensureColumn('galleries', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
  if (!hadSortOrder) {
    const rows = db.prepare('SELECT id FROM galleries ORDER BY date DESC, created_at DESC').all();
    const set = db.prepare('UPDATE galleries SET sort_order = ? WHERE id = ?');
    rows.forEach((row, idx) => set.run(idx + 1, row.id));
  }
}

// One-time migration: the old model was one drive_folder_id column per
// gallery; it's now a full gallery_drive_folders table (a gallery can
// mirror several folders). Carries any existing single-folder link
// forward as a real gallery_drive_folders row -- never dropped, so a
// rollback to an older version still has drive_folder_id intact.
const legacyFolderGalleries = db
  .prepare(`SELECT id, drive_folder_id FROM galleries WHERE drive_folder_id IS NOT NULL AND drive_folder_id != ''`)
  .all();
for (const gallery of legacyFolderGalleries) {
  const already = db
    .prepare('SELECT 1 FROM gallery_drive_folders WHERE gallery_id = ? AND folder_id = ?')
    .get(gallery.id, gallery.drive_folder_id);
  if (already) continue;
  db.prepare(
    `INSERT INTO gallery_drive_folders (id, gallery_id, folder_id, folder_name, created_at) VALUES (?, ?, ?, '', ?)`,
  ).run(crypto.randomUUID(), gallery.id, gallery.drive_folder_id, new Date().toISOString());
}

// Backfills drive_file_id (extracted from the /api/drive/image?file_id=...
// proxy URL already stored) onto any pre-existing Drive-sourced photo that
// predates this column -- purely informational/for the "from Drive" badge
// in the admin UI, and lets the new sync engine recognize these as already
// imported (skips re-inserting a duplicate) without retroactively linking
// them to a specific gallery_drive_folders row, so they're never
// auto-removed by a mirror sync they were never actually part of.
const untaggedDrivePhotos = db
  .prepare(`SELECT id, preview_url, original_url FROM gallery_photos WHERE drive_file_id IS NULL`)
  .all();
const backfillFileId = db.prepare('UPDATE gallery_photos SET drive_file_id = ? WHERE id = ?');
for (const photo of untaggedDrivePhotos) {
  const match = /[?&]file_id=([^&]+)/.exec(photo.preview_url) || /[?&]file_id=([^&]+)/.exec(photo.original_url);
  if (match) backfillFileId.run(decodeURIComponent(match[1]), photo.id);
}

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

// Same idea for the "logo" shown in the site header, footer and homepage
// (Portal.tsx) plus the admin header and login screen -- backfills the
// shipped default so nothing changes visually until an admin uploads their
// own via Admin -> Startseite -> "Branding".
db.prepare(
  `UPDATE site_settings SET logo_url = '/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png' WHERE id = 1 AND logo_url = ''`,
).run();

// One-time drafted Datenschutzerklärung (GDPR privacy notice), only fills
// it in while the field is still empty so it never overwrites text an
// admin already edited. Reflects this app's actual data processing (no
// analytics/tracking, no contact form, admin-only auth cookie, favorites
// in localStorage, Drive used only as a backend tool) rather than a
// generic boilerplate template — still worth a lawyer's review before
// relying on it, especially the section on photos of identifiable people.
const DATENSCHUTZ_TEXT = `1. Verantwortlicher

Verantwortlicher für die Datenverarbeitung auf dieser Website im Sinne der Datenschutz-Grundverordnung (DSGVO) ist:

Tom Krause
krause.productions
Meißnerstraße 90
34134 Kassel

E-Mail: tom.krause.email@gmx.de
Telefon: 0176 30151913

2. Ihre Rechte

Ihnen stehen uns gegenüber grundsätzlich folgende Rechte hinsichtlich Ihrer personenbezogenen Daten zu:
- Recht auf Auskunft (Art. 15 DSGVO)
- Recht auf Berichtigung (Art. 16 DSGVO)
- Recht auf Löschung (Art. 17 DSGVO)
- Recht auf Einschränkung der Verarbeitung (Art. 18 DSGVO)
- Recht auf Datenübertragbarkeit (Art. 20 DSGVO)
- Recht auf Widerspruch gegen die Verarbeitung (Art. 21 DSGVO)

Wenden Sie sich dazu jederzeit gerne an die oben genannte Kontaktadresse.

Zudem steht Ihnen ein Beschwerderecht bei einer Datenschutz-Aufsichtsbehörde zu, z.B. bei der für Hessen zuständigen Aufsichtsbehörde:
Der Hessische Beauftragte für Datenschutz und Informationsfreiheit
Postfach 3163, 65021 Wiesbaden

3. Hosting und Server-Logfiles

Diese Website wird bei der Strato AG (Otto-Ostrowski-Straße 7, 10249 Berlin) auf einem eigenen Server (VPS) gehostet. Beim Aufruf der Website werden automatisch technische Informationen in Server-Logfiles gespeichert, die Ihr Browser übermittelt, insbesondere IP-Adresse, Datum und Uhrzeit der Anfrage, aufgerufene Seite, Browsertyp und -version, Betriebssystem sowie die verweisende URL (Referrer).

Diese Daten dienen ausschließlich der technischen Bereitstellung und Absicherung des Betriebs (Art. 6 Abs. 1 lit. f DSGVO, berechtigtes Interesse an einem funktionsfähigen und sicheren Betrieb der Website), werden nicht mit anderen Datenquellen zusammengeführt und nach Ablauf der technisch erforderlichen Speicherdauer automatisch gelöscht.

4. Cookies und lokale Speicherung im Browser

Diese Website verwendet keine Tracking- oder Analyse-Cookies:
- Ein einzelner technischer Cookie (krause_admin_session) wird ausschließlich gesetzt, wenn sich der Betreiber im internen Administrationsbereich der Website anmeldet. Besucher der öffentlichen Seiten erhalten diesen Cookie nicht.
- Die Funktion "Favoriten" (Herz-Symbol) speichert eine Liste ausgewählter Fotos technisch bedingt lokal im Browser des jeweiligen Besuchers ("Local Storage"). Diese Daten verbleiben ausschließlich auf Ihrem Gerät, werden zu keinem Zeitpunkt an unseren Server übermittelt und lassen sich jederzeit durch Löschen der Browserdaten entfernen.

Es findet auf dieser Website kein Einsatz von Google Analytics, Facebook-Pixel, eingebundenen Google-Fonts oder vergleichbaren Drittanbieter-Diensten statt.

5. Google Drive (internes Werkzeug)

Zur Verwaltung von Foto- und Videomaterial nutzt der Betreiber im internen Administrationsbereich optional Google Drive. Dort abgelegte Dateien werden serverseitig abgerufen und zwischengespeichert, bevor sie auf der Website angezeigt werden — der Browser der Websitebesucher stellt zu keinem Zeitpunkt eine eigene Verbindung zu Google-Servern her. Es werden dabei keine personenbezogenen Daten von Websitebesuchern an Google übermittelt.

6. Aktivitätsprotokoll bei Galerien

Für den internen Gebrauch protokolliert der Betreiber im Administrationsbereich, wann ein Foto oder eine ZIP-Datei aus einer Galerie heruntergeladen wurde und wann eine passwortgeschützte Galerie mit dem richtigen Passwort entsperrt wurde. Gespeichert werden dabei ausschließlich der Galerie- und Dateiname sowie der Zeitpunkt — keine IP-Adresse, kein Cookie, kein Browser- oder Gerätekennzeichen und keine sonstigen Daten, die Sie unmittelbar als Person identifizieren. Rechtsgrundlage ist das berechtigte Interesse des Betreibers, den Zugriff auf privat geteilte Galerien nachvollziehen zu können (Art. 6 Abs. 1 lit. f DSGVO). Bei einer Galerie, die gezielt nur an eine bestimmte Person weitergegeben wurde, kann der Betreiber allein durch dieses eigene Wissen (wem der Link bzw. das Passwort mitgeteilt wurde) auf die Identität der zugreifenden Person schließen — die Protokolldaten selbst enthalten eine solche Zuordnung jedoch nicht. Es werden die letzten 500 Einträge aufbewahrt; ältere werden automatisch gelöscht.

7. Kontaktaufnahme per E-Mail, WhatsApp und Instagram

Auf dieser Website werden lediglich Links bereitgestellt, über die Sie uns außerhalb der Website direkt kontaktieren können. Es gibt kein Kontaktformular auf der Website — über die Website selbst werden keine Nachrichteninhalte gespeichert oder verarbeitet.

E-Mail: Wenn Sie uns per E-Mail (tom.krause.email@gmx.de) kontaktieren, wird Ihre Anfrage inklusive aller darin enthaltenen personenbezogenen Daten (z.B. Name, E-Mail-Adresse, Inhalt der Nachricht) zum Zwecke der Bearbeitung Ihrer Anfrage gespeichert. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b bzw. f DSGVO. Das E-Mail-Postfach wird bei GMX (1&1 Mail & Media GmbH) gehostet.

WhatsApp: Sie können uns über die auf der Website verlinkte Rufnummer (0176 30151913) per WhatsApp kontaktieren. WhatsApp ist ein Dienst der WhatsApp Ireland Limited, einer Tochtergesellschaft der Meta Platforms, Inc. (USA). Beim Versenden einer Nachricht werden Ihre Telefonnummer und der Inhalt Ihrer Nachricht durch WhatsApp verarbeitet; hierbei kann es zu einer Übermittlung von Daten in die USA kommen. Es gilt die Datenschutzerklärung von WhatsApp (https://www.whatsapp.com/legal/privacy-policy). Nach Angaben von WhatsApp werden hierfür EU-Standardvertragsklauseln als Garantie für ein angemessenes Datenschutzniveau verwendet.

Instagram: Sie können uns zudem über unser Instagram-Profil (@krause.productions) per Direktnachricht kontaktieren. Instagram wird von der Meta Platforms Ireland Limited betrieben. Es gilt die Datenschutzerklärung von Instagram (https://privacy.instagram.com/). Auch hierbei kann es zu einer Datenübermittlung in die USA kommen, für die Meta nach eigenen Angaben ebenfalls EU-Standardvertragsklauseln verwendet.

Auf den technischen Ablauf und Umfang der Datenverarbeitung durch WhatsApp und Instagram/Meta haben wir keinen Einfluss.

8. Veröffentlichung von Foto- und Videomaterial

Ein Teil der auf dieser Website gezeigten Fotos und Videos entsteht im Rahmen von Veranstaltungen (z.B. Konzerten) und kann erkennbare Personen zeigen. Die Veröffentlichung solcher Aufnahmen erfolgt im Rahmen der jeweiligen Vereinbarung mit Veranstaltern/Auftraggebern bzw. auf Grundlage berechtigter Interessen im Sinne von Art. 6 Abs. 1 lit. f DSGVO unter Berücksichtigung des Kunsturhebergesetzes (KUG). Sollten Sie auf einer hier veröffentlichten Aufnahme erkennbar abgebildet sein und der Veröffentlichung widersprechen wollen, wenden Sie sich bitte an die oben genannte Kontaktadresse — wir werden Ihr Anliegen zeitnah prüfen.

9. Aktualität und Änderung dieser Datenschutzerklärung

Durch die Weiterentwicklung dieser Website oder Änderungen gesetzlicher Vorgaben kann es notwendig werden, diese Datenschutzerklärung anzupassen.`;

db.prepare(`UPDATE site_settings SET datenschutz_text = ? WHERE id = 1 AND datenschutz_text = ''`).run(
  DATENSCHUTZ_TEXT,
);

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
