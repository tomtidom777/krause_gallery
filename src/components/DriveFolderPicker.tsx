import { useState } from 'react';
import { driveApi } from '@/lib/api';
import type { DriveFolder } from '@/lib/api';
import { HardDrive, RefreshCw, Folder, ChevronRight, FolderCheck } from 'lucide-react';

type Crumb = { id: string; name: string };

export function DriveFolderPicker({
  onPick,
  onPickFolder,
  mode = 'files',
  label = 'Aus Drive hinzufügen',
  mediaFilter = 'all',
  size = 'thumbnail',
  buttonLabel = 'Ausgewähltes Foto hinzufügen',
  multiple = false,
}: {
  onPick?: (fileId: string, fileName: string, isVideo: boolean) => void | Promise<void>;
  /** Only used when mode === 'folder': called with the currently open folder. */
  onPickFolder?: (folderId: string, folderName: string) => void | Promise<void>;
  /** 'files' (default) browses into a folder to pick photos/videos inside
   * it; 'folder' browses the same tree but to link the folder itself
   * (no file listing is even fetched). */
  mode?: 'files' | 'folder';
  label?: string;
  /** Restrict the file list to images, videos, or both (default). */
  mediaFilter?: 'all' | 'image' | 'video';
  /** Which proxied image size onPick's fileId/url should resolve to. */
  size?: 'thumbnail' | 'full';
  buttonLabel?: string;
  /** Allow checking several files in the folder and adding them all at once. */
  multiple?: boolean;
}) {
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [path, setPath] = useState<Crumb[]>([]);
  const [subfolders, setSubfolders] = useState<DriveFolder[]>([]);
  const [files, setFiles] = useState<Array<{ id: string; name: string; mimeType: string }>>([]);
  const [selectedFile, setSelectedFile] = useState('');
  const [checkedFiles, setCheckedFiles] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const mimeQuery =
    mediaFilter === 'image'
      ? "mimeType contains 'image/'"
      : mediaFilter === 'video'
        ? "mimeType contains 'video/'"
        : "(mimeType contains 'image/' or mimeType contains 'video/')";

  const loadLevel = async (folderId: string | undefined) => {
    setLoading(true);
    setError('');
    setSelectedFile('');
    setCheckedFiles(new Set());
    try {
      const [foldersData, filesData] = await Promise.all([
        driveApi.folders(folderId),
        mode === 'folder'
          ? Promise.resolve({ files: [] })
          : driveApi.files(`'${folderId || 'root'}' in parents and ${mimeQuery} and trashed=false`),
      ]);
      setSubfolders(foldersData.files ?? []);
      setFiles(filesData.files ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google Drive nicht verbunden. Verbinde Drive im Admin unter „Google Drive".',
      );
      setSubfolders([]);
      setFiles([]);
    }
    setLoading(false);
  };

  const start = () => {
    setStarted(true);
    setPath([]);
    loadLevel(undefined);
  };

  const enterFolder = (folder: Crumb) => {
    setPath((p) => [...p, folder]);
    loadLevel(folder.id);
  };

  const goToRoot = () => {
    setPath([]);
    loadLevel(undefined);
  };

  const goToCrumb = (index: number) => {
    setPath((p) => p.slice(0, index + 1));
    loadLevel(path[index].id);
  };

  const handleAdd = () => {
    if (!selectedFile) return;
    const file = files.find((f) => f.id === selectedFile);
    const isVideo = file?.mimeType?.includes('video/') ?? false;
    onPick?.(driveApi.imageUrl(selectedFile, size), file?.name ?? 'Media', isVideo);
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
      await onPick?.(driveApi.imageUrl(id, size), file?.name ?? 'Media', isVideo);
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
          onClick={started ? goToRoot : start}
          disabled={loading}
          className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> {started ? 'Neu laden' : 'Ordner laden'}
        </button>
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}

      {started && (
        <>
          {/* Breadcrumb */}
          <div className="flex items-center gap-1 text-xs text-stone-400 flex-wrap">
            <button
              type="button"
              onClick={goToRoot}
              className={path.length === 0 ? 'text-stone-200' : 'hover:text-stone-200 transition-colors'}
            >
              Mein Drive
            </button>
            {path.map((crumb, idx) => (
              <span key={crumb.id} className="flex items-center gap-1">
                <ChevronRight className="w-3 h-3" />
                <button
                  type="button"
                  onClick={() => goToCrumb(idx)}
                  className={idx === path.length - 1 ? 'text-stone-200' : 'hover:text-stone-200 transition-colors'}
                >
                  {crumb.name}
                </button>
              </span>
            ))}
          </div>

          {loading && <p className="text-xs text-stone-500">Lade …</p>}

          {/* Subfolders of the current level — click to navigate deeper */}
          {!loading && subfolders.length > 0 && (
            <div className="space-y-0.5">
              {subfolders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => enterFolder(f)}
                  className="w-full flex items-center gap-2 text-xs text-stone-300 hover:bg-white/5 hover:text-stone-100 px-2 py-1.5 rounded transition-colors text-left"
                >
                  <Folder className="w-3.5 h-3.5 text-stone-500 flex-shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-stone-600 flex-shrink-0" />
                </button>
              ))}
            </div>
          )}

          {!loading && subfolders.length === 0 && files.length === 0 && mode === 'files' && (
            <p className="text-xs text-stone-500">Dieser Ordner ist leer.</p>
          )}

          {mode === 'folder' && path.length > 0 && (
            <button
              type="button"
              onClick={() => onPickFolder?.(path[path.length - 1].id, path[path.length - 1].name)}
              className="w-full flex items-center justify-center gap-2 text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors"
            >
              <FolderCheck className="w-3.5 h-3.5" /> Diesen Ordner verknüpfen: "{path[path.length - 1].name}"
            </button>
          )}

          {/* Fotos/Videos of the current level */}
          {mode === 'files' && files.length > 0 && !multiple && (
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

          {mode === 'files' && files.length > 0 && multiple && (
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
        </>
      )}
    </div>
  );
}
