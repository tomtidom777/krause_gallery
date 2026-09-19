import { useState } from 'react';
import { driveApi } from '@/lib/api';
import type { DriveFolder } from '@/lib/api';
import { HardDrive, RefreshCw } from 'lucide-react';

export function DriveFolderPicker({
  onPick,
  label = 'Aus Drive hinzufügen',
  mediaFilter = 'all',
  size = 'thumbnail',
  buttonLabel = 'Ausgewähltes Foto hinzufügen',
  multiple = false,
}: {
  onPick: (fileId: string, fileName: string, isVideo: boolean) => void | Promise<void>;
  label?: string;
  /** Restrict the file list to images, videos, or both (default). */
  mediaFilter?: 'all' | 'image' | 'video';
  /** Which proxied image size onPick's fileId/url should resolve to. */
  size?: 'thumbnail' | 'full';
  buttonLabel?: string;
  /** Allow checking several files in the folder and adding them all at once. */
  multiple?: boolean;
}) {
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState('');
  const [files, setFiles] = useState<Array<{ id: string; name: string; mimeType: string }>>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [selectedFile, setSelectedFile] = useState('');
  const [checkedFiles, setCheckedFiles] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const loadFolders = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await driveApi.folders();
      setFolders(data.files ?? []);
    } catch {
      setError('Google Drive nicht verbunden. Verbinde Drive im Admin unter „Google Drive".');
    }
    setLoading(false);
  };

  const mimeQuery =
    mediaFilter === 'image'
      ? "mimeType contains 'image/'"
      : mediaFilter === 'video'
        ? "mimeType contains 'video/'"
        : "(mimeType contains 'image/' or mimeType contains 'video/')";

  const loadFiles = async (folderId: string) => {
    setSelectedFolder(folderId);
    setSelectedFile('');
    setCheckedFiles(new Set());
    if (!folderId) { setFiles([]); return; }
    setLoadingFiles(true);
    setError('');
    try {
      const query = `'${folderId}' in parents and ${mimeQuery} and trashed=false`;
      const data = await driveApi.files(query);
      setFiles(data.files ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dateien konnten nicht geladen werden.');
      setFiles([]);
    }
    setLoadingFiles(false);
  };

  const handleAdd = () => {
    if (!selectedFile) return;
    const file = files.find((f) => f.id === selectedFile);
    const isVideo = file?.mimeType?.includes('video/') ?? false;
    onPick(
      driveApi.imageUrl(selectedFile, size),
      file?.name ?? 'Media',
      isVideo,
    );
    setSelectedFile('');
  };

  const toggleChecked = (id: string) => {
    setCheckedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllChecked = () => {
    setCheckedFiles((prev) => (prev.size === files.length ? new Set() : new Set(files.map((f) => f.id))));
  };

  const handleAddChecked = async () => {
    if (checkedFiles.size === 0 || adding) return;
    setAdding(true);
    for (const id of checkedFiles) {
      const file = files.find((f) => f.id === id);
      const isVideo = file?.mimeType?.includes('video/') ?? false;
      await onPick(driveApi.imageUrl(id, size), file?.name ?? 'Media', isVideo);
    }
    setCheckedFiles(new Set());
    setAdding(false);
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

      {!loadingFiles && selectedFolder && files.length === 0 && !error && (
        <p className="text-xs text-stone-500">
          Keine Fotos oder Videos in diesem Ordner gefunden (Unterordner werden nicht automatisch durchsucht).
        </p>
      )}

      {files.length > 0 && !multiple && (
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
            {buttonLabel}
          </button>
        </>
      )}

      {files.length > 0 && multiple && (
        <>
          <div className="flex items-center justify-between text-xs text-stone-400">
            <span>{checkedFiles.size} von {files.length} ausgewählt</span>
            <button type="button" onClick={toggleAllChecked} className="underline hover:text-stone-200 transition-colors">
              {checkedFiles.size === files.length ? 'Keine' : 'Alle'} auswählen
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto space-y-1 border border-white/10 rounded-md p-2">
            {files.map((f) => (
              <label
                key={f.id}
                className="flex items-center gap-2 text-xs text-stone-300 hover:text-stone-100 px-1.5 py-1 rounded cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checkedFiles.has(f.id)}
                  onChange={() => toggleChecked(f.id)}
                  className="accent-stone-300"
                />
                <span className="truncate">{f.name}</span>
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={handleAddChecked}
            disabled={checkedFiles.size === 0 || adding}
            className="text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors disabled:opacity-50"
          >
            {adding
              ? 'Fügt hinzu …'
              : checkedFiles.size > 0
                ? `${checkedFiles.size} Datei(en) hinzufügen`
                : buttonLabel}
          </button>
        </>
      )}
    </div>
  );
}
