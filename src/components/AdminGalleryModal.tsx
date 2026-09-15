import { useEffect, useState } from 'react';
import { adminGalleriesApi, driveApi, siteSettingsApi } from '@/lib/api';
import type { Gallery, DriveFolder } from '@/lib/api';
import { X, Lock, Unlock, HardDrive, FolderOpen, RefreshCw, EyeOff, Stamp } from 'lucide-react';
import { CoverImagePicker } from '@/components/CoverImagePicker';
import { openFolderPicker } from '@/lib/googleDrivePicker';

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
  const [published, setPublished] = useState(gallery?.published ?? false);
  const [unlisted, setUnlisted] = useState(gallery?.unlisted ?? false);
  const [watermarkEnabled, setWatermarkEnabled] = useState(gallery?.watermark_enabled ?? false);
  const [watermarkConfigured, setWatermarkConfigured] = useState(true);

  useEffect(() => {
    siteSettingsApi
      .get()
      .then((s) => setWatermarkConfigured(!!s && s.watermark_mode !== 'none'))
      .catch(() => setWatermarkConfigured(true));
  }, []);
  const [driveFolderId, setDriveFolderId] = useState(gallery?.drive_folder_id ?? '');
  const [driveFolderName, setDriveFolderName] = useState('');
  const [password, setPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const hasPassword = gallery?.protected ?? false;
  const [pickingFolder, setPickingFolder] = useState(false);
  const [pickerError, setPickerError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState('');

  // The classic dropdown-based folder list is the default (only needs the
  // OAuth connection, no separate API key) — the native Google Picker is
  // opt-in, since its own "invalid API key" error shows inside Google's
  // widget itself and can block the page underneath, with no way for us
  // to detect or recover from it.
  const [useClassicFolders, setUseClassicFolders] = useState(true);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);

  const loadFolders = async () => {
    setLoadingFolders(true);
    try {
      const data = await driveApi.folders();
      setFolders(data.files ?? []);
    } catch { /* ignore */ }
    setLoadingFolders(false);
  };

  const pickFolder = async () => {
    setPickingFolder(true);
    setPickerError('');
    try {
      const folder = await openFolderPicker();
      if (folder) {
        setDriveFolderId(folder.id);
        setDriveFolderName(folder.name);
      }
    } catch (err) {
      // Picker unavailable (e.g. GOOGLE_API_KEY missing/invalid) — fall
      // back to the classic dropdown instead of just erroring out.
      setPickerError(err instanceof Error ? err.message : 'Google Picker konnte nicht geöffnet werden.');
      setUseClassicFolders(true);
      loadFolders();
    }
    setPickingFolder(false);
  };

  const syncFromDrive = async () => {
    if (!gallery || !driveFolderId) return;
    setSyncing(true);
    setSyncResult('');
    try {
      const data = await adminGalleriesApi.syncFromDrive(gallery.id, driveFolderId);
      setSyncResult(`${data.inserted} neue Fotos hinzugefügt, ${data.skipped} bereits vorhanden.`);
    } catch (e) {
      setSyncResult(e instanceof Error ? `Fehler: ${e.message}` : 'Sync fehlgeschlagen.');
    }
    setSyncing(false);
  };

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
        drive_folder_id: driveFolderId || null,
        watermark_enabled: watermarkEnabled,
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
          <div className="grid grid-cols-2 gap-4">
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
          <CoverImagePicker value={coverUrl} onChange={setCoverUrl} name={name} venue={venue} date={date} />
          <div className="border border-white/10 rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm text-stone-200">
              <HardDrive className="w-4 h-4 text-stone-400" />
              <span>Google-Drive-Ordner</span>
            </div>

            {useClassicFolders ? (
              <>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={loadFolders}
                    disabled={loadingFolders}
                    className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingFolders ? 'animate-spin' : ''}`} /> Ordner laden
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseClassicFolders(false)}
                    className="text-xs text-stone-500 hover:text-stone-300 underline transition-colors"
                  >
                    Google Picker probieren
                  </button>
                </div>
                {folders.length > 0 ? (
                  <select value={driveFolderId} onChange={(e) => setDriveFolderId(e.target.value)} className="modal-input">
                    <option value="">— Kein Ordner —</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={driveFolderId}
                    onChange={(e) => setDriveFolderId(e.target.value)}
                    placeholder={loadingFolders ? 'Lade Ordner …' : 'Ordner-ID oder Ordner laden'}
                    className="modal-input"
                  />
                )}
              </>
            ) : driveFolderId ? (
              <div className="flex items-center justify-between gap-3 bg-white/[0.02] border border-white/5 rounded-lg px-3 py-2">
                <div className="min-w-0 flex items-center gap-2 text-sm text-stone-200">
                  <FolderOpen className="w-4 h-4 text-stone-400 flex-shrink-0" />
                  <span className="truncate">{driveFolderName || driveFolderId}</span>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <button type="button" onClick={pickFolder} disabled={pickingFolder} className="text-xs text-stone-400 hover:text-stone-200 transition-colors disabled:opacity-50">
                    Ändern
                  </button>
                  <button
                    type="button"
                    onClick={() => { setDriveFolderId(''); setDriveFolderName(''); }}
                    className="text-xs text-red-400 hover:text-red-300 transition-colors"
                  >
                    Entfernen
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={pickFolder}
                  disabled={pickingFolder}
                  className="text-xs bg-white/5 border border-white/10 text-stone-200 px-3 py-2 rounded-md hover:bg-white/10 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5" /> {pickingFolder ? 'Öffnet …' : 'Ordner durchsuchen …'}
                </button>
                <button
                  type="button"
                  onClick={() => { setUseClassicFolders(true); loadFolders(); }}
                  className="text-xs text-stone-500 hover:text-stone-300 underline transition-colors"
                >
                  Popup-Probleme? Einfache Auswahl verwenden
                </button>
              </div>
            )}
            {pickerError && (
              <p className="text-xs text-red-400">
                Google Picker: {pickerError} — einfache Ordnerliste wird stattdessen verwendet.
              </p>
            )}

            {isEdit && driveFolderId && (
              <button
                type="button"
                onClick={syncFromDrive}
                disabled={syncing}
                className="text-xs bg-white/5 border border-white/10 text-stone-200 px-3 py-2 rounded-md hover:bg-white/10 transition-colors disabled:opacity-50"
              >
                {syncing ? 'Synchronisiert …' : 'Fotos aus Drive laden'}
              </button>
            )}
            {syncResult && <p className="text-xs text-stone-400">{syncResult}</p>}
          </div>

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
            <label className="flex items-center gap-2 text-sm text-stone-200 cursor-pointer">
              <input
                type="checkbox"
                checked={watermarkEnabled}
                onChange={(e) => setWatermarkEnabled(e.target.checked)}
                className="accent-stone-400"
              />
              <Stamp className="w-3.5 h-3.5 flex-shrink-0" />
              Wasserzeichen auf alle Fotos dieser Galerie anwenden
            </label>
            {watermarkEnabled && !watermarkConfigured && (
              <p className="text-xs text-amber-400 pl-6">
                Es ist noch kein Wasserzeichen konfiguriert — im Admin-Tab „Wasserzeichen" ein Bild oder einen Text hinterlegen.
              </p>
            )}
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
