import { useEffect, useState } from 'react';
import { siteSettingsApi, uploadsApi } from '@/lib/api';
import type { SiteSettings } from '@/lib/api';
import { Save, ExternalLink, Upload } from 'lucide-react';
import { applyFavicon } from '@/lib/favicon';

export function AdminSiteSettings() {
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(false);
  const [uploadingFavicon, setUploadingFavicon] = useState(false);
  const [faviconError, setFaviconError] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState('');

  useEffect(() => {
    siteSettingsApi.get().then((data) => {
      setSettings(data);
      setLoading(false);
    });
  }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    await siteSettingsApi.save({
      hero_title: settings.hero_title,
      hero_subtitle: settings.hero_subtitle,
      about_title: settings.about_title,
      about_subtitle: settings.about_subtitle,
      about_instagram: settings.about_instagram,
      about_email: settings.about_email,
      about_phone: settings.about_phone,
      about_whatsapp: settings.about_whatsapp,
      home_name: settings.home_name,
      home_location: settings.home_location,
      home_tagline: settings.home_tagline,
      permalink_base_url: settings.permalink_base_url,
      impressum_text: settings.impressum_text,
      favicon_url: settings.favicon_url,
      logo_url: settings.logo_url,
      datenschutz_text: settings.datenschutz_text,
      site_title: settings.site_title,
    });
    setSaving(false);
    setSavedAt(true);
    setTimeout(() => setSavedAt(false), 2000);
  };

  if (loading) return <p className="text-stone-500 text-sm">Lade …</p>;

  const s = settings ?? {
    id: 1,
    hero_title: '',
    hero_subtitle: '',
    about_title: '',
    about_subtitle: '',
    about_instagram: '',
    about_email: '',
    about_phone: '',
    about_whatsapp: '',
    home_name: '',
    home_location: '',
    home_tagline: '',
    permalink_base_url: '',
    impressum_text: '',
    favicon_url: '',
    logo_url: '',
    datenschutz_text: '',
    site_title: '',
    updated_at: '',
  };

  const update = (field: keyof SiteSettings, value: string) => {
    setSettings({ ...s, [field]: value } as SiteSettings);
  };

  const uploadFavicon = async (file: File | undefined) => {
    if (!file) return;
    setUploadingFavicon(true);
    setFaviconError('');
    try {
      const { url } = await uploadsApi.upload(file);
      update('favicon_url', url);
      applyFavicon(url);
    } catch (err) {
      setFaviconError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
    setUploadingFavicon(false);
  };

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setUploadingLogo(true);
    setLogoError('');
    try {
      const { url } = await uploadsApi.upload(file);
      update('logo_url', url);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    }
    setUploadingLogo(false);
  };

  return (
    <div className="max-w-2xl space-y-8">
      <h1 className="text-2xl font-light tracking-tight">Startseite anpassen</h1>

      {/* Branding */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Branding</h2>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Logo</label>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-lg bg-[#0a0a0a] border border-white/10 flex items-center justify-center flex-shrink-0 overflow-hidden">
              {s.logo_url ? (
                <img src={s.logo_url} alt="Logo" className="w-full h-full object-contain p-2 brightness-0 invert" />
              ) : (
                <span className="text-stone-400 text-xs">—</span>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors cursor-pointer disabled:opacity-50">
              <Upload className="w-3.5 h-3.5" /> {uploadingLogo ? 'Lädt hoch …' : 'Bild hochladen'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                disabled={uploadingLogo}
                onChange={(e) => uploadLogo(e.target.files?.[0])}
                className="hidden"
              />
            </label>
          </div>
          {logoError && <p className="text-xs text-red-400 mt-1.5">{logoError}</p>}
          <p className="text-xs text-stone-500 mt-1.5">
            Erscheint oben links im Header, im Footer und auf der Startseite. Am besten ein
            freigestelltes Bild (transparenter Hintergrund) — wird wie in der Vorschau oben
            einheitlich weiß eingefärbt.
          </p>
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Browser-Tab-Titel</label>
          <input
            value={s.site_title}
            onChange={(e) => update('site_title', e.target.value)}
            placeholder="KRAUSE Gallery — krause.productions"
            className="modal-input"
          />
          <p className="text-xs text-stone-500 mt-1.5">
            Der Text im Browser-Tab (und beim Speichern als Lesezeichen).
          </p>
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Icon (Favicon)</label>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-white flex items-center justify-center flex-shrink-0 overflow-hidden">
              {s.favicon_url ? (
                <img src={s.favicon_url} alt="Favicon" className="w-full h-full object-contain" />
              ) : (
                <span className="text-stone-400 text-xs">—</span>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors cursor-pointer disabled:opacity-50">
              <Upload className="w-3.5 h-3.5" /> {uploadingFavicon ? 'Lädt hoch …' : 'Bild hochladen'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={uploadingFavicon}
                onChange={(e) => uploadFavicon(e.target.files?.[0])}
                className="hidden"
              />
            </label>
          </div>
          {faviconError && <p className="text-xs text-red-400 mt-1.5">{faviconError}</p>}
          <p className="text-xs text-stone-500 mt-1.5">
            Am besten ein quadratisches Bild (PNG mit transparentem Hintergrund funktioniert gut).
          </p>
        </div>
      </div>

      {/* Gallery page */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Galerien-Seite</h2>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Überschrift</label>
          <input
            value={s.hero_title}
            onChange={(e) => update('hero_title', e.target.value)}
            placeholder="Galerien"
            className="modal-input"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Unterüberschrift</label>
          <textarea
            value={s.hero_subtitle}
            onChange={(e) => update('hero_subtitle', e.target.value)}
            rows={2}
            className="modal-input resize-none"
          />
        </div>
      </div>

      {/* Contact page */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Kontakt-Seite</h2>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Überschrift</label>
          <input
            value={s.about_title}
            onChange={(e) => update('about_title', e.target.value)}
            placeholder="Kontakt"
            className="modal-input"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Unterüberschrift</label>
          <textarea
            value={s.about_subtitle}
            onChange={(e) => update('about_subtitle', e.target.value)}
            rows={2}
            className="modal-input resize-none"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Instagram-Link</label>
          <input
            value={s.about_instagram}
            onChange={(e) => update('about_instagram', e.target.value)}
            placeholder="https://instagram.com/..."
            className="modal-input"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">E-Mail</label>
          <input
            value={s.about_email}
            onChange={(e) => update('about_email', e.target.value)}
            placeholder="kontakt@example.com"
            className="modal-input"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Telefon</label>
          <input
            value={s.about_phone}
            onChange={(e) => update('about_phone', e.target.value)}
            placeholder="+49..."
            className="modal-input"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">WhatsApp</label>
          <input
            value={s.about_whatsapp}
            onChange={(e) => update('about_whatsapp', e.target.value)}
            placeholder="+49... (leer lassen, um den WhatsApp-Button auszublenden)"
            className="modal-input"
          />
        </div>
      </div>

      {/* Home page */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Homepage</h2>
        <p className="text-xs text-stone-500 leading-relaxed">
          Die Startseite (Klick auf das Logo oben links) — Name, Ort und Kurzbeschreibung
          darunter. Instagram/E-Mail/Telefon/WhatsApp kommen aus dem Kontakt-Bereich oben.
        </p>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Name</label>
          <input
            value={s.home_name}
            onChange={(e) => update('home_name', e.target.value)}
            placeholder="Tom Krause"
            className="modal-input"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Ort</label>
          <input
            value={s.home_location}
            onChange={(e) => update('home_location', e.target.value)}
            placeholder="Kassel, Germany"
            className="modal-input"
          />
        </div>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Kurzbeschreibung</label>
          <textarea
            value={s.home_tagline}
            onChange={(e) => update('home_tagline', e.target.value)}
            rows={3}
            placeholder={'📷 Photo & 🎥 Video\n🎵 Concerts | Events | More\n📍 Based in Kassel'}
            className="modal-input resize-y"
          />
          <p className="text-xs text-stone-500 mt-1.5">Jede Zeile wird als eigene Zeile angezeigt.</p>
        </div>
      </div>

      {/* Impressum */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Impressum</h2>
        <p className="text-xs text-stone-500 leading-relaxed">
          Freier Text, öffentlich unter "Impressum" im Footer erreichbar. Leer lassen, um die Seite
          auszublenden. Absätze durch Leerzeilen trennen — Zeilenumbrüche werden übernommen. Ist
          bereits mit einer Vorlage vorausgefüllt — Platzhalter in GROSSBUCHSTABEN durch deine
          echten Angaben ersetzen (z.B. NAME, STRASSE UND HAUSNUMMER, TELEFONNUMMER).
        </p>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Impressum-Text</label>
          <textarea
            value={s.impressum_text}
            onChange={(e) => update('impressum_text', e.target.value)}
            rows={10}
            placeholder={'Firma / Name\nStraße Nr.\nPLZ Ort\n\nE-Mail: ...\nTelefon: ...'}
            className="modal-input resize-y font-mono text-xs"
          />
        </div>
      </div>

      {/* Datenschutz */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Datenschutzerklärung</h2>
        <p className="text-xs text-stone-500 leading-relaxed">
          Freier Text, öffentlich unter "Datenschutz" im Footer erreichbar. Leer lassen, um die
          Seite auszublenden. Ist bereits mit einem Entwurf vorausgefüllt, der zu den tatsächlichen
          Daten dieser App passt (keine Rechtsberatung — bei Unsicherheit lohnt sich eine Prüfung
          durch eine Anwältin/einen Anwalt).
        </p>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Datenschutz-Text</label>
          <textarea
            value={s.datenschutz_text}
            onChange={(e) => update('datenschutz_text', e.target.value)}
            rows={16}
            className="modal-input resize-y font-mono text-xs"
          />
        </div>
      </div>

      {/* Permalinks */}
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-stone-200 tracking-wide uppercase">Permalinks (Galerie-Links)</h2>
          <a
            href="/docs/permalink-setup.html"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Einrichtungsanleitung
          </a>
        </div>
        <p className="text-xs text-stone-500 leading-relaxed">
          Optional: Adresse eines Cloudflare-Worker-Permalinks (siehe Anleitung), der Galerie-Links auch nach
          einem Hoster- oder Domainwechsel weiterhin funktionieren lässt. Leer lassen, um Links wie bisher mit
          der aktuellen Adresse dieser Seite zu erstellen.
        </p>
        <div>
          <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Permalink-Basis-URL</label>
          <input
            value={s.permalink_base_url}
            onChange={(e) => update('permalink_base_url', e.target.value)}
            placeholder="https://krause-gallery-permalink.dein-name.workers.dev"
            className="modal-input"
          />
        </div>
      </div>

      <button
        onClick={save}
        disabled={saving}
        className="flex items-center gap-2 bg-stone-100 text-stone-900 px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-white transition-colors disabled:opacity-50"
      >
        <Save className="w-4 h-4" /> {saving ? 'Speichert …' : savedAt ? 'Gespeichert' : 'Speichern'}
      </button>
    </div>
  );
}
