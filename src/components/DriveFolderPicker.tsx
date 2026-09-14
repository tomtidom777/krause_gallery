import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { DriveFolder } from '@/lib/supabase';
import { HardDrive, RefreshCw } from 'lucide-react';

export function DriveFolderPicker({
  onPick,
  label = 'Aus Drive hinzufügen',
}: {
  onPick: (fileId: string, fileName: string, isVideo: boolean) => void;
  label?: string;
}) {
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState('');
  const [files, setFiles] = useState<Array<{ id: string; name: string; mimeType: string }>>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [selectedFile, setSelectedFile] = useState('');
  const [error, setError] = useState('');

  const loadFolders = async () => {
    setLoading(true);
    setError('');
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-api/folders`, {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setFolders((data.files ?? []) as DriveFolder[]);
      } else {
        setError(data.error ?? 'Fehler beim Laden der Ordner');
      }
    } catch {
      setError('Google Drive nicht verbunden. Verbinde Drive im Admin unter „Google Drive".');
    }
    setLoading(false);
  };

  const loadFiles = async (folderId: string) => {
    setSelectedFolder(folderId);
    setSelectedFile('');
    if (!folderId) { setFiles([]); return; }
    setLoadingFiles(true);
    setError('');
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const query = encodeURIComponent(`'${folderId}' in parents and (mimeType contains 'image/' or mimeType contains 'video/') and trashed=false`);
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-api/files?q=${query}`,
        { headers: { Authorization: `Bearer ${session?.access_token}` } },
      );
      const data = await res.json();
      if (res.ok) {
        setFiles(data.files ?? []);
      } else {
        setError(data.error ?? 'Fehler beim Laden der Dateien');
      }
    } catch {
      setError('Dateien konnten nicht geladen werden.');
    }
    setLoadingFiles(false);
  };

  const proxyBase = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-api/image`;

  const handleAdd = () => {
    if (!selectedFile) return;
    const file = files.find((f) => f.id === selectedFile);
    const isVideo = file?.mimeType?.includes('video/') ?? false;
    onPick(
      `${proxyBase}?file_id=${selectedFile}&size=thumbnail`,
      file?.name ?? 'Media',
      isVideo,
    );
    setSelectedFile('');
  };

  return (
    <div className="bg-white/[0.02] border border-white/10 rounded-lg p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm text-stone-200">
          <HardDrive className="w-4 h-4 text-stone-400" />
          <span>{label}</span>
        </div>
        <button
          type="button"
          onClick={loadFolders}
          disabled={loading}
          className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Ordner laden
        </button>
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}

      {folders.length > 0 && (
        <select
          value={selectedFolder}
          onChange={(e) => loadFiles(e.target.value)}
          className="modal-input"
        >
          <option value="">— Ordner wählen —</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>{f.name}</option>
          ))}
        </select>
      )}

      {loadingFiles && <p className="text-xs text-stone-500">Lade Dateien …</p>}

      {files.length > 0 && (
        <>
          <select
            value={selectedFile}
            onChange={(e) => setSelectedFile(e.target.value)}
            className="modal-input"
          >
            <option value="">— Foto wählen —</option>
            {files.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!selectedFile}
            className="text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors disabled:opacity-50"
          >
            Ausgewähltes Foto hinzufügen
          </button>
        </>
      )}
    </div>
  );
}
