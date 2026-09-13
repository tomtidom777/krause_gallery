import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Gallery, DriveFolder } from '@/lib/supabase';
import { X, Lock, Unlock, HardDrive, RefreshCw } from 'lucide-react';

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
  const [driveFolderId, setDriveFolderId] = useState(gallery?.drive_folder_id ?? '');
  const [password, setPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState('');

  useEffect(() => {
    if (!gallery) return;
    supabase
      .from('gallery_secrets')
      .select('gallery_id')
      .eq('gallery_id', gallery.id)
      .maybeSingle()
      .then(({ data }) => setHasPassword(!!data));
  }, [gallery]);

  const loadFolders = async () => {
    setLoadingFolders(true);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-api/folders`, {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setFolders((data.files ?? []) as DriveFolder[]);
      }
    } catch { /* ignore */ }
    setLoadingFolders(false);
  };

  const syncFromDrive = async () => {
    if (!gallery || !driveFolderId) return;
    setSyncing(true);
    setSyncResult('');
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-api/sync?folder_id=${driveFolderId}&gallery_id=${gallery.id}`,
        { headers: { Authorization: `Bearer ${session?.access_token}` } },
      );
      const data = await res.json();
      if (res.ok) {
        setSyncResult(`${data.inserted} neue Fotos hinzugefügt, ${data.skipped} bereits vorhanden.`);
      } else {
        setSyncResult(`Fehler: ${data.error ?? 'Unbekannt'}`);
      }
    } catch (e) {
      setSyncResult('Sync fehlgeschlagen.');
    }
    setSyncing(false);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);

    let galleryId = gallery?.id;

    if (isEdit) {
      const { error: updErr } = await supabase
        .from('galleries')
        .update({
          name,
          date,
          venue,
          description,
          cover_url: coverUrl,
          published,
          drive_folder_id: driveFolderId || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', gallery!.id);
      if (updErr) { setError(updErr.message); setSaving(false); return; }
    } else {
      const { data, error: insErr } = await supabase
        .from('galleries')
        .insert({
          name,
          date,
          venue,
          description,
          cover_url: coverUrl,
          published,
          drive_folder_id: driveFolderId || null,
        })
        .select()
        .single();
      if (insErr) { setError(insErr.message); setSaving(false); return; }
      galleryId = (data as Gallery).id;
    }

    // Handle password
    if (galleryId) {
      if (removePassword) {
        await supabase.rpc('set_gallery_password', { p_gallery_id: galleryId, p_password: '' });
      } else if (password) {
        await supabase.rpc('set_gallery_password', { p_gallery_id: galleryId, p_password: password });
      }
    }

    setSaving(false);
    onSaved();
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
          <Field label="Titelbild (URL)">
            <input value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="https://…" className="modal-input" />
          </Field>
          <div className="border border-white/10 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm text-stone-200">
                <HardDrive className="w-4 h-4 text-stone-400" />
                <span>Google-Drive-Ordner</span>
              </div>
              <button
                type="button"
                onClick={loadFolders}
                disabled={loadingFolders}
                className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingFolders ? 'animate-spin' : ''}`} /> Ordner laden
              </button>
            </div>
            {folders.length > 0 ? (
              <select
                value={driveFolderId}
                onChange={(e) => setDriveFolderId(e.target.value)}
                className="modal-input"
              >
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
              placeholder={isEdit ? 'Neues Passwort (leer = unverändert)' : 'Passwort (leer = öffentlich)'}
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

          <label className="flex items-center gap-2 text-sm text-stone-200 cursor-pointer">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              className="accent-stone-400"
            />
            Veröffentlicht
          </label>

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
