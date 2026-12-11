import { useState } from 'react';
import { uploadsApi, driveApi, type CoverCrop } from '@/lib/api';
import { Link2, Upload, HardDrive, X, Crop } from 'lucide-react';
import { CoverCropEditor } from '@/components/CoverCropEditor';
import { CoverBanner } from '@/components/CoverBanner';
import { openMediaPicker } from '@/lib/googleDrivePicker';
import { DriveFolderPicker } from '@/components/DriveFolderPicker';

type Tab = 'url' | 'upload' | 'drive';

/** Set with a cropped cover: the uncropped original and the editor settings. */
export type CoverCropInfo = { sourceUrl: string; crop: CoverCrop };

type Editing = {
  /** What the editor shows. */
  src: string;
  /** Original already stored somewhere (Drive, URL, earlier upload). */
  sourceUrl?: string;
  /** Fresh file from the PC, uploaded only once the admin confirms. */
  file?: File;
  crop?: CoverCrop | null;
};

export function CoverImagePicker({
  value,
  onChange,
  name,
  venue,
  date,
  autoBanner,
  onAutoBannerChange,
  fallbackPreviewUrl,
  cropInfo,
}: {
  value: string;
  /** `info` is set for a cropped cover, omitted for an uncropped one. */
  onChange: (url: string, info?: CoverCropInfo) => void;
  cropInfo?: CoverCropInfo | null;
  name: string;
  venue: string;
  date: string;
  /** Whether an empty `value` falls back to the generated name/venue/year
   * banner (true) or to the gallery's own first photo (false). */
  autoBanner: boolean;
  onAutoBannerChange: (enabled: boolean) => void;
  /** The gallery's current first-photo URL, used as the live preview when
   * `autoBanner` is off and no explicit cover is set. */
  fallbackPreviewUrl?: string;
}) {
  const [tab, setTab] = useState<Tab>('url');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [pickingDrive, setPickingDrive] = useState(false);
  const [driveError, setDriveError] = useState('');
  // The classic dropdown-based picker is the default (only needs the OAuth
  // connection, no separate API key) — the native Google Picker is opt-in.
  const [useClassicPicker, setUseClassicPicker] = useState(true);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  const closeEditor = () => {
    if (editing?.file) URL.revokeObjectURL(editing.src);
    setEditing(null);
    setFileInputKey((k) => k + 1);
  };

  // Every newly picked image goes through the crop editor first.
  const handleUpload = (file: File | undefined) => {
    if (!file) return;
    setUploadError('');
    setEditing({ src: URL.createObjectURL(file), file });
  };
  const editPicked = (url: string) => setEditing({ src: url, sourceUrl: url });
  // Re-open the crop of the current cover, from its original if it has one.
  const editCurrent = () =>
    cropInfo?.sourceUrl
      ? setEditing({ src: cropInfo.sourceUrl, sourceUrl: cropInfo.sourceUrl, crop: cropInfo.crop })
      : setEditing({ src: value, sourceUrl: value });

  const confirmCrop = async (blob: Blob, crop: CoverCrop) => {
    if (!editing) return;
    const cropped = new File([blob], 'titelbild.jpg', { type: 'image/jpeg' });
    const [source, result] = await Promise.all([
      editing.file ? uploadsApi.upload(editing.file).then((r) => r.url) : Promise.resolve(editing.sourceUrl ?? ''),
      uploadsApi.upload(cropped),
    ]);
    onChange(result.url, { sourceUrl: source, crop });
    closeEditor();
  };

  const skipCrop = async () => {
    if (!editing) return;
    if (editing.file) {
      setUploading(true);
      try {
        const { url } = await uploadsApi.upload(editing.file);
        onChange(url);
      } finally {
        setUploading(false);
      }
    } else if (editing.sourceUrl) {
      onChange(editing.sourceUrl);
    }
    closeEditor();
  };

  const pickFromDrive = async () => {
    setPickingDrive(true);
    setDriveError('');
    try {
      const [file] = await openMediaPicker({ mediaFilter: 'image', multiple: false });
      if (file) editPicked(driveApi.imageUrl(file.id, 'full'));
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Auswahl fehlgeschlagen.');
      setUseClassicPicker(true);
    }
    setPickingDrive(false);
  };

  return (
    <div>
      <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Titelbild</label>

      {/* Live preview, in the 4:5 format of the public gallery card */}
      <div className="mb-3 rounded-lg overflow-hidden aspect-[4/5] w-40 bg-black/40">
        {value ? (
          <img src={value} alt="" className="w-full h-full object-cover" />
        ) : !autoBanner && fallbackPreviewUrl ? (
          <img src={fallbackPreviewUrl} alt="" className="w-full h-full object-cover" />
        ) : (
          <CoverBanner name={name} venue={venue} date={date} className="w-full h-full" />
        )}
      </div>

      {value && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
          <button
            type="button"
            onClick={editCurrent}
            className="text-xs text-stone-200 hover:text-white flex items-center gap-1 transition-colors"
          >
            <Crop className="w-3.5 h-3.5" /> Zuschneiden & bearbeiten
          </button>
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-xs text-stone-400 hover:text-red-400 flex items-center gap-1 transition-colors"
          >
            <X className="w-3.5 h-3.5" /> Titelbild entfernen
          </button>
        </div>
      )}

      <label className="flex items-center gap-2 text-xs text-stone-400 cursor-pointer mb-1">
        <input
          type="checkbox"
          checked={autoBanner}
          onChange={(e) => onAutoBannerChange(e.target.checked)}
          className="accent-stone-400"
        />
        Generiertes Banner (Name/Ort/Jahr) verwenden, wenn kein Titelbild gesetzt ist
      </label>
      <p className="text-xs text-stone-500 mb-3">
        {autoBanner ? (
          'Ohne Titelbild wird ein Banner mit Name, Ort und Jahr angezeigt.'
        ) : fallbackPreviewUrl ? (
          'Ohne Titelbild wird stattdessen automatisch das erste Foto der Galerie als Titelbild verwendet.'
        ) : (
          <span className="text-amber-400/80">
            Noch keine Fotos in dieser Galerie — bis eines hochgeladen ist, wird trotzdem
            das Banner angezeigt.
          </span>
        )}
      </p>

      {/* Source tabs */}
      <div className="flex gap-2 mb-3">
        <TabButton active={tab === 'url'} onClick={() => setTab('url')} icon={<Link2 className="w-3.5 h-3.5" />} label="URL" />
        <TabButton active={tab === 'upload'} onClick={() => setTab('upload')} icon={<Upload className="w-3.5 h-3.5" />} label="Vom PC" />
        <TabButton active={tab === 'drive'} onClick={() => setTab('drive')} icon={<HardDrive className="w-3.5 h-3.5" />} label="Google Drive" />
      </div>

      {tab === 'url' && (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://…"
          className="modal-input"
        />
      )}

      {tab === 'upload' && (
        <div className="space-y-2">
          <input
            key={fileInputKey}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={uploading}
            onChange={(e) => handleUpload(e.target.files?.[0])}
            className="block w-full text-sm text-stone-400 file:mr-3 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-stone-100 file:text-stone-900 hover:file:bg-white file:cursor-pointer cursor-pointer"
          />
          <p className="text-xs text-stone-500">Nach der Auswahl kannst du das Bild zuschneiden und anpassen.</p>
          {uploading && <p className="text-xs text-stone-400">Lädt hoch …</p>}
          {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}
        </div>
      )}

      {tab === 'drive' && (
        <div className="space-y-2">
          {useClassicPicker ? (
            <>
              <DriveFolderPicker
                label="Titelbild aus Drive wählen"
                mediaFilter="image"
                size="full"
                buttonLabel="Als Titelbild verwenden"
                onPick={(url) => editPicked(url)}
              />
              <button
                type="button"
                onClick={() => setUseClassicPicker(false)}
                className="text-xs text-stone-500 hover:text-stone-300 underline transition-colors"
              >
                Google Picker probieren
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={pickFromDrive}
              disabled={pickingDrive}
              className="text-xs bg-stone-100 text-stone-900 px-3 py-2 rounded-md font-medium hover:bg-white transition-colors disabled:opacity-50"
            >
              {pickingDrive ? 'Öffnet …' : 'Titelbild aus Drive wählen …'}
            </button>
          )}
          {driveError && (
            <p className="text-xs text-red-400">
              Google Picker: {driveError} — einfache Auswahl wird stattdessen verwendet.
            </p>
          )}
        </div>
      )}

      {editing && (
        <CoverCropEditor
          src={editing.src}
          initialCrop={editing.crop}
          name={name}
          meta={[date ? new Date(date).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '', venue]
            .filter(Boolean)
            .join(' · ')}
          onCancel={closeEditor}
          onConfirm={confirmCrop}
          onSkip={skipCrop}
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border transition-colors ${
        active ? 'border-stone-300 text-white bg-white/10' : 'border-white/10 text-stone-400 hover:text-stone-200'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
