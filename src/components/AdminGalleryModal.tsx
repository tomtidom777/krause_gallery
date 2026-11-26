import { useState } from 'react';
import { adminGalleriesApi } from '@/lib/api';
import type { Gallery } from '@/lib/api';
import { X, Lock, Unlock, EyeOff, CalendarClock } from 'lucide-react';
import { CoverImagePicker } from '@/components/CoverImagePicker';

export function AdminGalleryModal({
  gallery,
  onClose,
  onSaved,
}: {
  gallery?: Gallery | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!gallery;
  const [name, setName] = useState(gallery?.name ?? '');
  const [date, setDate] = useState(gallery?.date ?? new Date().toISOString().slice(0, 10));
  const [venue, setVenue] = useState(gallery?.venue ?? '');
  const [description, setDescription] = useState(gallery?.description ?? '');
  const [coverUrl, setCoverUrl] = useState(gallery?.cover_url ?? '');
  const [autoCoverBanner, setAutoCoverBanner] = useState(gallery?.auto_cover_banner ?? true);
  const [published, setPublished] = useState(gallery?.published ?? false);
  const [unlisted, setUnlisted] = useState(gallery?.unlisted ?? false);
  const [expiresAt, setExpiresAt] = useState(gallery?.expires_at ?? '');
  const [password, setPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const hasPassword = gallery?.protected ?? false;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);

    try {
      const payload = {
        name,
        date,
        venue,
        description,
        cover_url: coverUrl,
        published,
        unlisted,
        auto_cover_banner: autoCoverBanner,
        expires_at: expiresAt || null,
      };

      const saved = isEdit
        ? await adminGalleriesApi.update(gallery!.id, payload)
        : await adminGalleriesApi.create(payload);

      if (removePassword) {
        await adminGalleriesApi.setPassword(saved.id, '');
      } else if (password) {
        await adminGalleriesApi.setPassword(saved.id, password);
      }

      setSaving(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-[#111] border border-white/10 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-[#111] border-b border-white/10 px-6 py-4 flex items-center justify-between">
          <h2 className="text-lg font-light tracking-wide">{isEdit ? 'Galerie bearbeiten' : 'Neue Galerie'}</h2>
          <button onClick={onClose} className="text-stone-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={save} className="p-6 space-y-4">
          <Field label="Galerie-Name">
            <input value={name} onChange={(e) => setName(e.target.value)} required className="modal-input" />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Datum">
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className="modal-input" />
            </Field>
            <Field label="Veranstaltungsort">
              <input value={venue} onChange={(e) => setVenue(e.target.value)} className="modal-input" />
            </Field>
          </div>
          <Field label="Beschreibung">
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="modal-input resize-none" />
          </Field>
          <CoverImagePicker
            value={coverUrl}
            onChange={setCoverUrl}
            name={name}
            venue={venue}
            date={date}
            autoBanner={autoCoverBanner}
            onAutoBannerChange={setAutoCoverBanner}
            fallbackPreviewUrl={gallery?.display_cover_url}
          />

          {isEdit && (
            <p className="text-xs text-stone-500 leading-relaxed">
              Fotos, Videos und verknüpfte Google-Drive-Ordner verwaltest du im Dialog "Fotos" der Galerie
              (Galerien-Liste → Button „Fotos").
            </p>
          )}

          {/* Password section */}
          <div className="border border-white/10 rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm">
              {hasPassword || password ? <Lock className="w-4 h-4 text-amber-400" /> : <Unlock className="w-4 h-4 text-stone-400" />}
              <span className="text-stone-200">Passwortschutz</span>
              {hasPassword && !removePassword && (
                <span className="text-xs text-amber-400/80">Aktiv</span>
              )}
            </div>
            <input
              type="password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setRemovePassword(false); }}
              placeholder={
                isEdit && hasPassword
                  ? 'Neues Passwort (leer = Schutz bleibt wie er ist)'
                  : 'Passwort (leer = kein Passwortschutz)'
              }
              className="modal-input"
            />
            {isEdit && hasPassword && (
              <label className="flex items-center gap-2 text-xs text-stone-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removePassword}
                  onChange={(e) => { setRemovePassword(e.target.checked); if (e.target.checked) setPassword(''); }}
                  className="accent-stone-400"
                />
                Passwortschutz entfernen
              </label>
            )}
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-stone-200 cursor-pointer">
              <input
                type="checkbox"
                checked={published}
                onChange={(e) => setPublished(e.target.checked)}
                className="accent-stone-400"
              />
              Veröffentlicht
            </label>
            <label className={`flex items-center gap-2 text-sm cursor-pointer ${published ? 'text-stone-200' : 'text-stone-600'}`}>
              <input
                type="checkbox"
                checked={unlisted}
                disabled={!published}
                onChange={(e) => setUnlisted(e.target.checked)}
                className="accent-stone-400"
              />
              <EyeOff className="w-3.5 h-3.5 flex-shrink-0" />
              Privat teilen — nicht in der Galerie-Übersicht, nur per Link erreichbar
            </label>
          </div>

          {/* Optional expiry ("gültig bis") */}
          <div className="border border-white/10 rounded-lg p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm text-stone-200">
              <CalendarClock className="w-4 h-4 text-stone-400" />
              <span>Verfügbar bis</span>
              <span className="text-xs text-stone-500">(optional)</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="modal-input"
              />
              {expiresAt && (
                <button
                  type="button"
                  onClick={() => setExpiresAt('')}
                  className="text-xs text-stone-400 hover:text-stone-200 whitespace-nowrap px-2"
                >
                  Entfernen
                </button>
              )}
            </div>
            <p className="text-xs text-stone-500 leading-relaxed">
              Nach diesem Tag ist die Galerie für Besucher automatisch nicht mehr erreichbar (auch nicht per
              Link) — Fotos und Einstellungen bleiben erhalten. Datum verlängern oder entfernen macht sie
              sofort wieder sichtbar.
            </p>
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="w-full bg-stone-100 text-stone-900 rounded-lg py-3 font-medium tracking-wide hover:bg-white transition-colors disabled:opacity-50"
          >
            {saving ? 'Speichert …' : isEdit ? 'Änderungen speichern' : 'Galerie erstellen'}
          </button>
        </form>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">{label}</label>
      {children}
    </div>
  );
}
