import { useEffect, useState } from 'react';
import { ArrowLeft, Lock, X, ChevronLeft, ChevronRight, Heart, Download, Check, Video, Loader2, Info, Maximize2, Folder, Music } from 'lucide-react';
import { ApiError, activityApi, galleriesApi, siteSettingsApi } from '@/lib/api';
import type { Gallery, GalleryPhoto, GallerySection, SiteSettings } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toggleFavorite, isFavorite, type FavoriteEntry } from '@/lib/favorites';
import { downloadFilesAsZip } from '@/lib/downloads';
import { WatermarkOverlay } from '@/components/WatermarkOverlay';
import { ProtectedImage } from '@/components/ProtectedImage';
import { isWatermarkConfigured } from '@/lib/watermark';
import { AudioArtwork, AudioTile } from '@/components/AudioCover';
import { ownCoverUrl } from '@/lib/media';

const isAudio = (p: GalleryPhoto) => p.media_type === 'audio';
const isVideoOrAudio = (p: GalleryPhoto) => p.media_type === 'video' || p.media_type === 'audio';
/** Favorites store a preview image -- an audio entry without own cover has none. */
const favoritePreview = (p: GalleryPhoto) =>
  isAudio(p) ? ownCoverUrl(p.preview_url, p.original_url, p.video_url) ?? '' : p.preview_url;

// A video whose preview_url is just the video file itself has no real
// poster image -- passing that as `poster` renders a black box. Without
// one, let the browser show the video's own early frame instead
// (preload metadata + a #t= media fragment).
// With a poster, a grid video loads nothing until played (`eager` -- the
// lightbox, opened on purpose -- starts buffering right away instead).
function videoSourceProps(photo: GalleryPhoto, eager = false) {
  const src = photo.video_url ?? photo.original_url;
  const hasPoster = photo.preview_url && photo.preview_url !== src && photo.preview_url !== photo.original_url;
  return hasPoster
    ? { src, poster: photo.preview_url, preload: eager ? ('auto' as const) : ('none' as const) }
    : { src: `${src}#t=0.5`, preload: eager ? ('auto' as const) : ('metadata' as const) };
}

const NO_SECTION = '__none__';

export function GalleryView({ gallery, onBack }: { gallery: Gallery; onBack: () => void }) {
  const isProtected = gallery.protected;
  const [unlocked, setUnlocked] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState<string | false>(false);
  const [checking, setChecking] = useState(false);
  const [allPhotos, setPhotos] = useState<GalleryPhoto[]>([]);
  // Optional folders ("Ordner") -- with none, the gallery is one flat grid.
  const [sections, setSections] = useState<GallerySection[]>([]);
  // null = folder overview (pick a folder first) | 'all' | a section id |
  // NO_SECTION (photos not in any folder)
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [loadingPhotos, setLoadingPhotos] = useState(true);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState<'all' | 'selection' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{
    done: number;
    total: number;
    stage: 'fetching' | 'zipping';
  }>({ done: 0, total: 0, stage: 'fetching' });
  const [downloadNote, setDownloadNote] = useState('');
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);
  const [showQualityInfo, setShowQualityInfo] = useState(false);

  useEffect(() => {
    siteSettingsApi.get().then(setSiteSettings).catch(() => setSiteSettings(null));
  }, []);

  // Whether a watermark is configured globally at all — whether it actually
  // applies to a given photo also depends on that photo's own
  // watermark_enabled flag (set per-photo in the admin photo manager).
  const watermarkReady = isWatermarkConfigured(siteSettings);
  const isPhotoWatermarked = (photo: GalleryPhoto) =>
    watermarkReady && photo.watermark_enabled && !isVideoOrAudio(photo);

  // Only folders that actually contain something are offered to visitors.
  const sectionIds = new Set(sections.map((s) => s.id));
  const countIn = (id: string) =>
    allPhotos.filter((p) => (id === NO_SECTION ? !p.section_id || !sectionIds.has(p.section_id) : p.section_id === id)).length;
  const visibleSections = sections.filter((s) => countIn(s.id) > 0);
  const looseCount = visibleSections.length > 0 ? countIn(NO_SECTION) : 0;
  // Folders only make sense with at least two things to choose between
  // (a single folder without loose photos is just shown as the gallery).
  const showFolders = visibleSections.length + (looseCount > 0 ? 1 : 0) >= 2;
  const currentSection: string | null = !showFolders
    ? 'all'
    : activeSection === null ||
        activeSection === 'all' ||
        (activeSection === NO_SECTION && looseCount > 0) ||
        visibleSections.some((s) => s.id === activeSection)
      ? activeSection
      : null;
  const folderOverview = currentSection === null;
  const photosIn = (id: string) =>
    id === NO_SECTION
      ? allPhotos.filter((p) => !p.section_id || !sectionIds.has(p.section_id))
      : allPhotos.filter((p) => p.section_id === id);
  const openFolder = (id: string | null) => {
    setActiveSection(id);
    setSelected(new Set());
    setLightboxIndex(null);
    setDownloadNote('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const photos =
    currentSection === null ? [] : currentSection === 'all' ? allPhotos : photosIn(currentSection);
  const currentSectionName =
    currentSection === null || currentSection === 'all'
      ? null
      : currentSection === NO_SECTION
        ? 'Weitere'
        : sections.find((s) => s.id === currentSection)?.name ?? null;
  const downloadablePhotos = photos.filter((p) => !isPhotoWatermarked(p));

  const checkPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    setPasswordError(false);
    try {
      const { photos, sections } = await galleriesApi.unlock(gallery.id, passwordInput);
      setPhotos(photos);
      setSections(sections ?? []);
      setLoadingPhotos(false);
      setUnlocked(true);
    } catch (err) {
      setPasswordError(
        err instanceof ApiError && err.status === 429
          ? err.message
          : 'Passwort falsch. Bitte versuche es erneut.',
      );
    }
    setChecking(false);
  };

  useEffect(() => {
    // Protected galleries have no session concept — checkPassword() already
    // sets `photos` directly from the /unlock response. The public
    // /photos endpoint always 401s for a protected gallery (it doesn't know
    // this client just unlocked it), so re-fetching here would just wipe out
    // the photos unlock just set.
    if (isProtected) return;
    setLoadingPhotos(true);
    galleriesApi
      .photos(gallery.id)
      .then((data) => setPhotos(data))
      .catch(() => setPhotos([]))
      .finally(() => setLoadingPhotos(false));
    galleriesApi
      .sections(gallery.id)
      .then(setSections)
      .catch(() => setSections([]));
  }, [gallery.id, isProtected]);

  const runBulkDownload = async (which: 'all' | 'selection', items: GalleryPhoto[], watermarkExcluded = 0) => {
    if (items.length === 0 || downloading) return;
    setDownloading(which);
    setDownloadNote('');
    setDownloadProgress({ done: 0, total: items.length, stage: 'fetching' });
    try {
      const { failed } = await downloadFilesAsZip(
        items.map((photo) => ({
          title: photo.title,
          url: isVideoOrAudio(photo) && photo.video_url ? photo.video_url : photo.original_url,
        })),
        `${gallery.name}${which === 'selection' ? '-auswahl' : currentSectionName ? `-${currentSectionName}` : ''}`,
        (done, total, stage) => setDownloadProgress({ done, total, stage }),
      );
      const notes: string[] = [];
      if (watermarkExcluded > 0) {
        notes.push(`${watermarkExcluded} wasserzeichengeschützte Datei(en) wurden nicht mit heruntergeladen.`);
      }
      if (failed > 0) {
        notes.push(`${failed} Datei(en) konnten nicht geladen werden und fehlen im ZIP.`);
      }
      setDownloadNote(notes.join(' '));
      activityApi
        .logDownload({
          gallery_id: gallery.id,
          gallery_name: gallery.name,
          detail: `ZIP – ${items.length} Datei(en)${which === 'all' && currentSectionName ? ` (Ordner „${currentSectionName}")` : ''}`,
        })
        .catch(() => {});
    } catch {
      setDownloadNote('Download ist fehlgeschlagen.');
    }
    setDownloading(null);
  };

  if (isProtected && !unlocked) {
    return (
      <section className="min-h-[80vh] flex items-center justify-center px-6">
        <div className="max-w-md w-full">
          <button
            onClick={onBack}
            className="flex items-center gap-2 text-sm text-stone-400 hover:text-stone-200 mb-8 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Zurück
          </button>
          <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-10 text-center">
            <div className="w-14 h-14 mx-auto mb-6 rounded-full bg-amber-500/10 flex items-center justify-center">
              <Lock className="w-6 h-6 text-amber-400" />
            </div>
            <h2 className="text-2xl font-light mb-2">Diese Galerie ist geschützt</h2>
            <p className="text-stone-400 text-sm mb-8">
              Bitte gib das Galerie-Passwort ein, um die Fotos zu sehen.
            </p>
            <form onSubmit={checkPassword} className="space-y-4">
              <input
                type="password"
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  setPasswordError(false);
                }}
                placeholder="Passwort"
                autoFocus
                className="w-full bg-transparent border border-white/15 rounded-lg px-4 py-3 text-center text-lg tracking-widest focus:border-amber-400/50 focus:outline-none transition-colors"
              />
              {passwordError && (
                <p className="text-red-400 text-sm">{passwordError}</p>
              )}
              <button
                type="submit"
                disabled={checking}
                className="w-full bg-stone-100 text-stone-900 rounded-lg py-3 font-medium tracking-wide hover:bg-white transition-colors disabled:opacity-50"
              >
                {checking ? 'Prüfe …' : 'Galerie öffnen'}
              </button>
            </form>
          </div>
        </div>
      </section>
    );
  }

  // Gallery content
  return (
    <section className="px-6 lg:px-10 py-12 max-w-7xl mx-auto">
      <button
        onClick={onBack}
        className="flex items-center gap-2 text-sm text-stone-400 hover:text-stone-200 mb-8 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Alle Galerien
      </button>

      <div className="mb-10">
        <h1 className="text-3xl md:text-5xl font-light tracking-tight mb-2">{gallery.name}</h1>
        <p className="text-stone-400 text-sm tracking-wide mb-3">
          {formatDate(gallery.date)} · {gallery.venue}
        </p>
        {gallery.description && (
          <p className="text-stone-300 max-w-2xl leading-relaxed">{gallery.description}</p>
        )}
      </div>

      {loadingPhotos ? (
        <div className="columns-1 md:columns-2 lg:columns-3 gap-4 space-y-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="bg-white/5 animate-pulse rounded-lg h-72 break-inside-avoid" />
          ))}
        </div>
      ) : allPhotos.length === 0 ? (
        <p className="text-stone-500 text-sm">Diese Galerie enthält noch keine Fotos.</p>
      ) : (
        <>
          <div className="mb-6">
            <button
              onClick={() => setShowQualityInfo((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-300 transition-colors"
            >
              <Info className="w-3.5 h-3.5" /> Fotos in reduzierter Qualität
            </button>
            {showQualityInfo && (
              <p className="text-xs text-stone-500 mt-2 max-w-md leading-relaxed">
                Damit die Galerie schnell lädt, werden die Fotos hier zunächst in reduzierter Auflösung
                angezeigt. Im Vollbild (Klick auf ein Foto) kannst du jederzeit auf "Volle Qualität
                anzeigen" tippen, um das Originalbild zu laden. Beim Herunterladen (einzeln oder als ZIP)
                erhältst du immer automatisch die volle Original-Qualität.
              </p>
            )}
          </div>

          {folderOverview ? (
            <FolderOverview
              folders={[
                ...visibleSections.map((sec) => ({ id: sec.id, name: sec.name, photos: photosIn(sec.id) })),
                ...(looseCount > 0 ? [{ id: NO_SECTION, name: 'Weitere', photos: photosIn(NO_SECTION) }] : []),
              ]}
              totalCount={allPhotos.length}
              isWatermarked={isPhotoWatermarked}
              siteSettings={siteSettings}
              onOpen={openFolder}
            />
          ) : (
          <>
          {showFolders && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-6">
              <button
                onClick={() => openFolder(null)}
                className="flex items-center gap-2 text-sm text-stone-300 hover:text-white border border-white/15 hover:border-white/30 rounded-full px-4 py-2 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" /> Alle Ordner
              </button>
              <h2 className="flex items-center gap-2 text-xl font-light">
                {currentSection === 'all' ? (
                  'Alle Fotos'
                ) : (
                  <>
                    <Folder className="w-5 h-5 text-stone-400" /> {currentSectionName}
                  </>
                )}
              </h2>
            </div>
          )}

          {/* Selection toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6 text-sm text-stone-400">
            <span>
              {selected.size > 0 ? `${selected.size} ausgewählt` : `${photos.length} ${photos.every(isAudio) ? 'Audio' : photos.every((x) => x.media_type === 'photo') ? 'Fotos' : 'Dateien'}`}
            </span>
            {downloadablePhotos.length === 0 ? (
              <span className="flex items-center gap-2 text-xs text-stone-500">
                <Lock className="w-3.5 h-3.5" /> Download deaktiviert (Wasserzeichen aktiv)
              </span>
            ) : (
              <div className="flex items-center gap-4">
                {selected.size > 0 && (
                  <button
                    onClick={() => {
                      const chosen = allPhotos.filter((p) => selected.has(p.id));
                      const downloadable = chosen.filter((p) => !isPhotoWatermarked(p));
                      runBulkDownload('selection', downloadable, chosen.length - downloadable.length);
                    }}
                    disabled={downloading !== null}
                    className="flex items-center gap-2 text-stone-200 hover:text-white transition-colors disabled:opacity-50"
                  >
                    {downloading === 'selection' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    Auswahl herunterladen
                  </button>
                )}
                <button
                  onClick={() => runBulkDownload('all', downloadablePhotos, photos.length - downloadablePhotos.length)}
                  disabled={downloading !== null}
                  className="flex items-center gap-2 text-stone-200 hover:text-white transition-colors disabled:opacity-50"
                >
                  {downloading === 'all' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {currentSectionName ? 'Ordner herunterladen' : 'Alle herunterladen'}
                </button>
              </div>
            )}
          </div>
          {downloading && (
            <div className="mb-4 space-y-1.5">
              <p className="text-xs text-stone-500">
                {downloadProgress.stage === 'zipping'
                  ? 'ZIP wird erstellt …'
                  : `Lade ${downloadProgress.done}/${downloadProgress.total} …`}
              </p>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden max-w-xs">
                <div
                  className={`h-full bg-stone-300 transition-all ${downloadProgress.stage === 'zipping' ? 'animate-pulse' : ''}`}
                  style={{
                    width:
                      downloadProgress.stage === 'zipping'
                        ? '100%'
                        : `${downloadProgress.total > 0 ? (downloadProgress.done / downloadProgress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          )}
          {downloadNote && <p className="text-xs text-amber-400 mb-4">{downloadNote}</p>}

          <div className="columns-1 md:columns-2 lg:columns-3 gap-4 space-y-4">
            {photos.map((photo, idx) => {
              const fav = isFavorite(photo.id);
              const sel = selected.has(photo.id);
              const marked = isPhotoWatermarked(photo);
              return (
                <div key={photo.id} className="break-inside-avoid relative group rounded-lg overflow-hidden">
                  {photo.media_type === 'video' && photo.video_url ? (
                    <video
                      {...videoSourceProps(photo)}
                      controls
                      playsInline
                      className="w-full object-cover"
                    />
                  ) : isAudio(photo) ? (
                    <AudioTile
                      title={photo.title}
                      previewUrl={photo.preview_url}
                      audioUrl={photo.video_url || photo.original_url}
                      originalUrl={photo.original_url}
                      onArtworkClick={() => setLightboxIndex(idx)}
                    />
                  ) : (
                    <ProtectedImage
                      protect={marked}
                      src={photo.preview_url}
                      alt={photo.title}
                      loading="lazy"
                      onClick={() => setLightboxIndex(idx)}
                      className="w-full cursor-zoom-in object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  )}
                  {marked && siteSettings && <WatermarkOverlay settings={siteSettings} />}
                  {isVideoOrAudio(photo) && (
                    <div className="absolute top-3 right-3 pointer-events-none">
                      <div className="bg-black/60 backdrop-blur-sm px-2 py-1 rounded-full">
                        {isAudio(photo) ? <Music className="w-3.5 h-3.5 text-white" /> : <Video className="w-3.5 h-3.5 text-white" />}
                      </div>
                    </div>
                  )}
                  <div className="absolute top-3 left-3 right-3 flex items-start justify-between opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none [&>*]:pointer-events-auto">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const entry: FavoriteEntry = {
                          photoId: photo.id,
                          galleryId: gallery.id,
                          previewUrl: favoritePreview(photo),
                          originalUrl: photo.original_url,
                          title: photo.title,
                          galleryName: gallery.name,
                          watermarked: marked,
                        };
                        toggleFavorite(entry);
                        // force re-render
                        setLightboxIndex((p) => p);
                      }}
                      className="w-9 h-9 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/70 transition-colors"
                    >
                      <Heart className={`w-4 h-4 ${fav ? 'fill-red-500 text-red-500' : ''}`} />
                    </button>
                    {!marked && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = new Set(selected);
                          if (sel) next.delete(photo.id);
                          else next.add(photo.id);
                          setSelected(next);
                        }}
                        className={`w-9 h-9 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
                          sel ? 'bg-stone-100 text-stone-900' : 'bg-black/50 text-white hover:bg-black/70'
                        }`}
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {photo.title && !isVideoOrAudio(photo) && (
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent p-3 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                      <p className="text-xs text-stone-200">{photo.title}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          </>
          )}
        </>
      )}

      {lightboxIndex !== null && photos[lightboxIndex] && (
        <Lightbox
          photos={photos}
          index={lightboxIndex}
          galleryName={gallery.name}
          galleryId={gallery.id}
          watermarkReady={watermarkReady}
          siteSettings={siteSettings}
          onClose={() => setLightboxIndex(null)}
          onPrev={() => setLightboxIndex((i) => (i! > 0 ? i! - 1 : photos.length - 1))}
          onNext={() => setLightboxIndex((i) => (i! < photos.length - 1 ? i! + 1 : 0))}
        />
      )}
    </section>
  );
}

type FolderEntry = { id: string; name: string; photos: GalleryPhoto[] };

/**
 * Entry screen of a gallery with folders: pick a folder first, so e.g. a
 * folder of watermarked copies and one of the clean originals never show
 * up mixed (and every photo twice). "Alle Fotos" is still offered.
 */
function FolderOverview({
  folders,
  totalCount,
  isWatermarked,
  siteSettings,
  onOpen,
}: {
  folders: FolderEntry[];
  totalCount: number;
  isWatermarked: (photo: GalleryPhoto) => boolean;
  siteSettings: SiteSettings | null;
  onOpen: (id: string) => void;
}) {
  return (
    <div>
      <p className="text-sm text-stone-400 mb-5">Wähle einen Ordner:</p>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4" aria-label="Ordner">
        {folders.map((folder) => {
          const cover =
            folder.photos.find((p) => !isVideoOrAudio(p)) ??
            folder.photos.find((p) => isAudio(p) && ownCoverUrl(p.preview_url, p.original_url, p.video_url)) ??
            folder.photos[0];
          const marked = cover ? isWatermarked(cover) : false;
          const videos = folder.photos.filter((p) => p.media_type === 'video').length;
          const audios = folder.photos.filter(isAudio).length;
          const images = folder.photos.length - videos - audios;
          return (
            <button
              key={folder.id}
              onClick={() => onOpen(folder.id)}
              data-folder={folder.name}
              className="group text-left rounded-xl overflow-hidden border border-white/10 hover:border-white/30 bg-white/[0.03] transition-colors"
            >
              <div className="relative aspect-[4/3] bg-white/5 overflow-hidden">
                {cover &&
                  (isAudio(cover) ? (
                    <AudioArtwork
                      title={cover.title}
                      previewUrl={cover.preview_url}
                      mediaUrls={[cover.original_url, cover.video_url]}
                      className="absolute inset-0 w-full h-full"
                    />
                  ) : cover.media_type === 'video' ? (
                    <video
                      {...videoSourceProps(cover)}
                      muted
                      playsInline
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                    />
                  ) : (
                    <ProtectedImage
                      protect={marked}
                      src={cover.preview_url}
                      alt=""
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  ))}
                {marked && siteSettings && <WatermarkOverlay settings={siteSettings} />}
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
                <Folder className="absolute top-3 left-3 w-5 h-5 text-white/90 drop-shadow pointer-events-none" />
              </div>
              <div className="px-4 py-3">
                <p className="text-stone-100 font-medium leading-snug line-clamp-2 break-words">{folder.name}</p>
                <p className="text-xs text-stone-500 mt-0.5">
                  {[images ? `${images} ${images === 1 ? 'Foto' : 'Fotos'}` : '', videos ? `${videos} ${videos === 1 ? 'Video' : 'Videos'}` : '', audios ? `${audios} Audio` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </button>
          );
        })}
      </div>
      <button
        onClick={() => onOpen('all')}
        className="mt-6 text-sm text-stone-400 hover:text-white underline underline-offset-4 transition-colors"
      >
        Alle {totalCount} Dateien auf einmal anzeigen
      </button>
    </div>
  );
}

function Lightbox({
  photos,
  index,
  galleryName,
  galleryId,
  watermarkReady,
  siteSettings,
  onClose,
  onPrev,
  onNext,
}: {
  photos: GalleryPhoto[];
  index: number;
  galleryName: string;
  galleryId: string;
  watermarkReady: boolean;
  siteSettings: SiteSettings | null;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const photo = photos[index];
  const photoWatermarked = watermarkReady && photo.watermark_enabled && photo.media_type !== 'video';
  const [fav, setFav] = useState(isFavorite(photo.id));
  // The lightbox opens with the same reduced-resolution preview used in the
  // grid (fast) -- "Volle Qualität anzeigen" swaps the <img> src to the full
  // original on demand, only for whoever actually wants to pixel-peep.
  // `fullQualityDone` (not just `fullQuality`) gates whether the button is
  // still rendered -- it only disappears once the original has actually
  // finished loading (the <img>'s onLoad fires), so it stays mounted and
  // visibly shows a "Lädt …" state for the whole wait instead of vanishing
  // the instant it's tapped, which on a slow connection looked like nothing
  // was happening (or like the lightbox itself had closed).
  const [fullQuality, setFullQuality] = useState(false);
  const [fullQualityLoading, setFullQualityLoading] = useState(false);
  const [fullQualityDone, setFullQualityDone] = useState(false);

  useEffect(() => {
    setFav(isFavorite(photo.id));
    setFullQuality(false);
    setFullQualityLoading(false);
    setFullQualityDone(false);
  }, [photo.id]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      // Arrow keys on a focused video seek within it (native controls) --
      // don't also jump to the previous/next photo.
      if (e.target instanceof HTMLMediaElement) return;
      if (e.key === 'ArrowLeft') onPrev();
      if (e.key === 'ArrowRight') onNext();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, onPrev, onNext]);

  const handleFav = () => {
    const entry: FavoriteEntry = {
      photoId: photo.id,
      galleryId,
      previewUrl: favoritePreview(photo),
      originalUrl: photo.original_url,
      title: photo.title,
      galleryName,
      watermarked: photoWatermarked,
    };
    toggleFavorite(entry);
    setFav(isFavorite(photo.id));
  };

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = photo.original_url;
    a.download = photo.title || (isAudio(photo) ? 'audio' : 'foto');
    a.target = '_blank';
    a.rel = 'noopener';
    a.click();
    activityApi
      .logDownload({ gallery_id: galleryId, gallery_name: galleryName, detail: photo.title || 'Foto' })
      .catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center" onClick={onClose}>
      <button className="absolute top-6 right-6 text-stone-400 hover:text-white z-10" onClick={onClose}>
        <X className="w-8 h-8" />
      </button>
      <button
        className="absolute left-4 md:left-8 text-stone-400 hover:text-white z-10"
        onClick={(e) => { e.stopPropagation(); onPrev(); }}
      >
        <ChevronLeft className="w-10 h-10" />
      </button>
      <button
        className="absolute right-4 md:right-8 text-stone-400 hover:text-white z-10"
        onClick={(e) => { e.stopPropagation(); onNext(); }}
      >
        <ChevronRight className="w-10 h-10" />
      </button>

      {/* Media, title and actions stacked in normal flow -- the title and the
          favorite/download bar used to be absolutely positioned *over* the
          bottom of the media, covering a video's own control bar (play,
          seek, volume) so it couldn't be clicked. */}
      <div className="flex flex-col items-center gap-3 px-4 pointer-events-none [&>*]:pointer-events-auto">
        {photo.media_type === 'video' && photo.video_url ? (
          <video
            {...videoSourceProps(photo, true)}
            controls
            autoPlay
            playsInline
            className="max-h-[calc(100vh-11rem)] max-w-[90vw] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        ) : isAudio(photo) ? (
          <div className="flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <AudioArtwork
              title={photo.title}
              previewUrl={photo.preview_url}
              mediaUrls={[photo.original_url, photo.video_url]}
              className="w-[min(70vw,calc(100vh-16rem))] aspect-square rounded-lg block"
            />
            <audio
              key={photo.id}
              src={photo.video_url || photo.original_url}
              controls
              autoPlay
              className="w-[min(70vw,calc(100vh-16rem))] min-w-[260px]"
            />
          </div>
        ) : (
          <div className="relative inline-block max-h-[calc(100vh-11rem)] max-w-[90vw]" onClick={(e) => e.stopPropagation()}>
            <ProtectedImage
              protect={photoWatermarked}
              src={fullQuality ? photo.original_url : photo.preview_url}
              alt={photo.title}
              onLoad={() => {
                setFullQualityLoading(false);
                if (fullQuality) setFullQualityDone(true);
              }}
              className="block max-h-[calc(100vh-11rem)] max-w-[90vw] object-contain"
            />
            {photoWatermarked && siteSettings && <WatermarkOverlay settings={siteSettings} />}
            {!fullQualityDone && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (fullQualityLoading) return;
                  setFullQualityLoading(true);
                  setFullQuality(true);
                }}
                disabled={fullQualityLoading}
                className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-black/60 backdrop-blur-sm text-stone-200 text-xs px-3 py-1.5 rounded-full hover:bg-black/80 transition-colors disabled:hover:bg-black/60 disabled:cursor-wait"
              >
                {fullQualityLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Lädt Originalqualität …
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" /> Volle Qualität anzeigen
                  </>
                )}
              </button>
            )}
          </div>
        )}
        {photo.title && <p className="text-stone-300 text-sm text-center" onClick={(e) => e.stopPropagation()}>{photo.title}</p>}
        <div className="flex items-center justify-center gap-6">
          <button
            onClick={(e) => { e.stopPropagation(); handleFav(); }}
            className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
          >
            <Heart className={`w-5 h-5 ${fav ? 'fill-red-500 text-red-500' : ''}`} />
          </button>
          {!photoWatermarked && (
            <button
              onClick={(e) => { e.stopPropagation(); handleDownload(); }}
              className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
            >
              <Download className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
