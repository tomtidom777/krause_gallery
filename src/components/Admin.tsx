import { useEffect, useState } from 'react';
import { authApi, adminGalleriesApi, driveApi, siteSettingsApi } from '@/lib/api';
import type { Gallery } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { AdminLogin } from '@/components/AdminLogin';
import { AdminPhotos } from '@/components/AdminPhotos';
import { AdminPortfolio } from '@/components/AdminPortfolio';
import { AdminGalleryModal } from '@/components/AdminGalleryModal';
import { AdminSiteSettings } from '@/components/AdminSiteSettings';
import { AdminWatermark } from '@/components/AdminWatermark';
import { AdminDriveCache } from '@/components/AdminDriveCache';
import { AdminActivity } from '@/components/AdminActivity';
import { AdminGalleryOrder } from '@/components/AdminGalleryOrder';
import { CoverBanner } from '@/components/CoverBanner';
import { Lock, EyeOff, LogOut, LayoutGrid, Briefcase, Eye, HardDrive, RefreshCw, Home, Link2, Copy, Check, Stamp, Bell, ArrowUpDown } from 'lucide-react';

type Route = 'portfolio' | 'galleries' | 'about' | 'admin';
type Tab = 'galleries' | 'portfolio' | 'drive' | 'site' | 'watermark' | 'activity';

// Used until site_settings.logo_url loads -- the shipped krause.productions logo.
const DEFAULT_LOGO_URL = '/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png';

export function Admin({
  authenticated,
  authReady,
  onAuthChange,
  navigate,
}: {
  authenticated: boolean;
  authReady: boolean;
  onAuthChange: () => void;
  navigate: (r: Route) => void;
}) {
  const [tab, setTab] = useState<Tab>('galleries');
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingGallery, setEditingGallery] = useState<Gallery | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [managingPhotos, setManagingPhotos] = useState<Gallery | null>(null);
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveChecking, setDriveChecking] = useState(false);
  const [permalinkBaseUrl, setPermalinkBaseUrl] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  const fetchGalleries = async () => {
    setLoading(true);
    try {
      const list = await adminGalleriesApi.list();
      setGalleries(list);
    } catch {
      setGalleries([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!authenticated) return;
    fetchGalleries();
    checkDriveStatus();
    siteSettingsApi
      .get()
      .then((s) => {
        setPermalinkBaseUrl(s?.permalink_base_url ?? '');
        setLogoUrl(s?.logo_url ?? '');
      })
      .catch(() => setPermalinkBaseUrl(''));
  }, [authenticated]);

  const checkDriveStatus = async () => {
    setDriveChecking(true);
    try {
      const data = await driveApi.status();
      setDriveConnected(data.connected === true);
    } catch { /* ignore */ }
    setDriveChecking(false);
  };

  const connectDrive = () => {
    window.location.href = driveApi.connectUrl();
  };

  const disconnectDrive = async () => {
    if (!confirm('Google Drive wirklich trennen?')) return;
    await driveApi.disconnect();
    setDriveConnected(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-stone-500">
        <p className="text-sm tracking-wide">Lade …</p>
      </div>
    );
  }

  if (!authenticated) {
    return <AdminLogin navigate={navigate} onLoggedIn={onAuthChange} />;
  }

  const handleSignOut = async () => {
    await authApi.logout();
    onAuthChange();
    navigate('galleries');
  };

  const togglePublished = async (g: Gallery) => {
    await adminGalleriesApi.update(g.id, { published: !g.published });
    fetchGalleries();
  };

  const deleteGallery = async (g: Gallery) => {
    if (!confirm(`Galerie „${g.name}" wirklich löschen? Alle Fotos werden entfernt.`)) return;
    await adminGalleriesApi.remove(g.id);
    fetchGalleries();
  };

  const createShareLink = async (g: Gallery) => {
    await adminGalleriesApi.createLink(g.id);
    fetchGalleries();
  };

  const deleteShareLink = async (g: Gallery) => {
    await adminGalleriesApi.removeLink(g.id);
    fetchGalleries();
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-stone-100">
      {/* Admin header */}
      <header className="fixed top-0 left-0 right-0 z-40 bg-[#0a0a0a]/90 backdrop-blur-md border-b border-white/5">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={logoUrl || DEFAULT_LOGO_URL}
              alt="krause.productions"
              className="h-8 w-auto brightness-0 invert"
            />
            <div className="hidden sm:block leading-tight">
              <div className="text-[10px] tracking-[0.3em] text-stone-400 uppercase">Admin</div>
              <div className="text-base font-light tracking-[0.15em] uppercase">KRAUSE Gallery</div>
            </div>
          </div>
          <div className="flex items-center gap-4 sm:gap-6">
            <button
              onClick={() => navigate('galleries')}
              className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1.5 transition-colors"
            >
              <Eye className="w-4 h-4" /> <span className="hidden sm:inline">Portal ansehen</span>
            </button>
            <button
              onClick={handleSignOut}
              className="text-xs text-stone-400 hover:text-red-400 flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-4 h-4" /> <span className="hidden sm:inline">Abmelden</span>
            </button>
          </div>
        </div>
      </header>

      <main className="pt-20 px-6 lg:px-10 py-10 max-w-7xl mx-auto">
        {/* Tabs */}
        <div className="flex items-center gap-1 mb-8 border-b border-white/5 overflow-x-auto">
          <TabButton active={tab === 'galleries'} onClick={() => setTab('galleries')} icon={<LayoutGrid className="w-4 h-4" />} label="Galerien" />
          <TabButton active={tab === 'portfolio'} onClick={() => setTab('portfolio')} icon={<Briefcase className="w-4 h-4" />} label="Portfolio" />
          <TabButton active={tab === 'drive'} onClick={() => setTab('drive')} icon={<HardDrive className="w-4 h-4" />} label="Google Drive" />
          <TabButton active={tab === 'site'} onClick={() => setTab('site')} icon={<Home className="w-4 h-4" />} label="Startseite" />
          <TabButton active={tab === 'watermark'} onClick={() => setTab('watermark')} icon={<Stamp className="w-4 h-4" />} label="Wasserzeichen" />
          <TabButton active={tab === 'activity'} onClick={() => setTab('activity')} icon={<Bell className="w-4 h-4" />} label="Aktivität" />
        </div>

        {tab === 'galleries' && (
          <>
            <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
              <h1 className="text-2xl font-light tracking-tight">
                {reordering ? 'Reihenfolge bearbeiten' : 'Galerien verwalten'}
              </h1>
              {!reordering && (
                <div className="flex items-center gap-2">
                  {galleries.length > 1 && (
                    <button
                      onClick={() => setReordering(true)}
                      className="flex items-center gap-2 border border-white/15 text-stone-200 px-4 py-2.5 rounded-lg text-sm hover:bg-white/5 transition-colors"
                    >
                      <ArrowUpDown className="w-4 h-4" />
                      <span className="hidden sm:inline">Reihenfolge bearbeiten</span>
                      <span className="sm:hidden">Sortieren</span>
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreate(true)}
                    className="bg-stone-100 text-stone-900 px-5 py-2.5 rounded-lg text-sm font-medium tracking-wide hover:bg-white transition-colors"
                  >
                    Neue Galerie
                  </button>
                </div>
              )}
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 bg-white/5 animate-pulse rounded-lg" />
                ))}
              </div>
            ) : galleries.length === 0 ? (
              <p className="text-stone-500 text-sm">Noch keine Galerien vorhanden.</p>
            ) : reordering ? (
              <AdminGalleryOrder galleries={galleries} onChange={setGalleries} onDone={() => setReordering(false)} />
            ) : (
              <div className="space-y-3">
                {galleries.map((g) => (
                  <GalleryRow
                    key={g.id}
                    gallery={g}
                    permalinkBaseUrl={permalinkBaseUrl}
                    onEdit={() => setEditingGallery(g)}
                    onPhotos={() => setManagingPhotos(g)}
                    onTogglePublished={() => togglePublished(g)}
                    onDelete={() => deleteGallery(g)}
                    onCreateLink={() => createShareLink(g)}
                    onDeleteLink={() => deleteShareLink(g)}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'portfolio' && <AdminPortfolio />}

        {tab === 'site' && <AdminSiteSettings />}

        {tab === 'watermark' && <AdminWatermark />}

        {tab === 'activity' && <AdminActivity />}

        {tab === 'drive' && (
          <div className="max-w-2xl">
            <h1 className="text-2xl font-light tracking-tight mb-6">Google Drive</h1>
            <div className="bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className={`w-3 h-3 rounded-full ${driveConnected ? 'bg-emerald-400' : 'bg-stone-600'}`} />
                <span className="text-sm text-stone-200">
                  {driveChecking ? 'Prüfe Verbindung …' : driveConnected ? 'Verbunden' : 'Nicht verbunden'}
                </span>
              </div>
              <p className="text-sm text-stone-400 leading-relaxed">
                Verbinde dein Google Drive, um Fotos aus Drive-Ordnern direkt in Galerien zu laden.
                Die Originaldateien bleiben in Google Drive; die Galerie zeigt optimierte Vorschauen.
              </p>
              <div className="flex items-center gap-3">
                {!driveConnected ? (
                  <button
                    onClick={connectDrive}
                    className="bg-stone-100 text-stone-900 px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-white transition-colors"
                  >
                    Google Drive verbinden
                  </button>
                ) : (
                  <button
                    onClick={disconnectDrive}
                    className="border border-red-500/20 text-red-400 px-5 py-2.5 rounded-lg text-sm hover:bg-red-500/10 transition-colors"
                  >
                    Trennen
                  </button>
                )}
                <button
                  onClick={checkDriveStatus}
                  className="text-stone-400 hover:text-stone-200 flex items-center gap-1.5 text-sm transition-colors"
                >
                  <RefreshCw className="w-4 h-4" /> Aktualisieren
                </button>
              </div>
            </div>
            <AdminDriveCache />
          </div>
        )}
      </main>

      {showCreate && (
        <AdminGalleryModal
          onClose={() => setShowCreate(false)}
          onSaved={() => { setShowCreate(false); fetchGalleries(); }}
        />
      )}
      {editingGallery && (
        <AdminGalleryModal
          gallery={editingGallery}
          onClose={() => setEditingGallery(null)}
          onSaved={() => { setEditingGallery(null); fetchGalleries(); }}
        />
      )}
      {managingPhotos && (
        <AdminPhotos
          gallery={managingPhotos}
          onClose={() => setManagingPhotos(null)}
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
      onClick={onClick}
      className={`flex items-center gap-2 px-4 py-3 text-sm tracking-wide border-b-2 whitespace-nowrap flex-shrink-0 transition-colors ${
        active
          ? 'border-stone-100 text-white'
          : 'border-transparent text-stone-400 hover:text-stone-200'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function GalleryRow({
  gallery,
  permalinkBaseUrl,
  onEdit,
  onPhotos,
  onTogglePublished,
  onDelete,
  onCreateLink,
  onDeleteLink,
}: {
  gallery: Gallery;
  permalinkBaseUrl: string;
  onEdit: () => void;
  onPhotos: () => void;
  onTogglePublished: () => void;
  onDelete: () => void;
  onCreateLink: () => void;
  onDeleteLink: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Prefer the stable Cloudflare Worker permalink (survives hosting/domain
  // changes, see public/docs/permalink-setup.html) when one is configured;
  // otherwise fall back to a link on whatever domain this admin page is
  // currently open on.
  const shareUrl = gallery.share_token
    ? permalinkBaseUrl
      ? `${permalinkBaseUrl.replace(/\/+$/, '')}/g/${gallery.share_token}`
      : `${window.location.origin}/g/${gallery.share_token}`
    : '';

  const copyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-white/[0.02] border border-white/5 rounded-xl p-4 flex flex-col md:flex-row md:flex-wrap md:items-center gap-4">
      <div className="flex items-center gap-4 flex-1 min-w-0">
        {gallery.display_cover_url ? (
          <img src={gallery.display_cover_url} alt="" className="w-16 h-16 rounded-lg object-cover flex-shrink-0" />
        ) : (
          <CoverBanner
            name={gallery.name}
            size="thumbnail"
            showText={false}
            className="w-16 h-16 rounded-lg flex-shrink-0"
          />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-medium truncate">{gallery.name}</h3>
            {gallery.protected && (
              <button
                onClick={() => setShowPassword(!showPassword)}
                title="Passwort anzeigen"
                className="flex-shrink-0"
              >
                <Lock className="w-3.5 h-3.5 text-amber-400 hover:text-amber-300 transition-colors" />
              </button>
            )}
            {gallery.expires_at && (
              <span
                title={`Verfügbar bis ${formatDate(gallery.expires_at)}`}
                className={`text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0 ${
                  gallery.expires_at < new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })
                    ? 'bg-red-500/10 text-red-400'
                    : 'bg-white/5 text-stone-400'
                }`}
              >
                {gallery.expires_at < new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })
                  ? 'Abgelaufen'
                  : `bis ${formatDate(gallery.expires_at)}`}
              </span>
            )}
            {gallery.unlisted && (
              <span title="Privat geteilt — nicht in der Übersicht">
                <EyeOff className="w-3.5 h-3.5 text-stone-400 flex-shrink-0" />
              </span>
            )}
          </div>
          <p className="text-xs text-stone-400 mt-0.5">
            {formatDate(gallery.date)} · {gallery.venue} · {gallery.photo_count ?? '—'} {gallery.photo_count === 1 ? 'Datei' : 'Dateien'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span
          className={`text-xs px-2.5 py-1 rounded-full ${
            gallery.published
              ? 'bg-emerald-500/10 text-emerald-400'
              : 'bg-stone-700/40 text-stone-400'
          }`}
        >
          {gallery.published ? 'Veröffentlicht' : 'Versteckt'}
        </span>
        <ActionBtn label="Bearbeiten" onClick={onEdit} />
        <ActionBtn label="Fotos" onClick={onPhotos} />
        <ActionBtn label={gallery.published ? 'Verstecken' : 'Veröffentlichen'} onClick={onTogglePublished} />
        <button
          onClick={() => { if (gallery.share_token) setShowLink(!showLink); else onCreateLink(); }}
          className="text-xs px-3 py-1.5 rounded-md border border-white/10 text-stone-300 hover:bg-white/5 transition-colors flex items-center gap-1.5 whitespace-nowrap"
        >
          <Link2 className="w-3 h-3" /> {gallery.share_token ? 'Link' : 'Link erstellen'}
        </button>
        <ActionBtn label="Löschen" onClick={onDelete} danger />
      </div>

      {showLink && gallery.share_token && (
        <div className="w-full flex items-center gap-2 bg-white/[0.02] border border-white/5 rounded-lg p-3">
          <input
            readOnly
            value={shareUrl}
            className="flex-1 bg-transparent text-xs text-stone-300 outline-none"
            onFocus={(e) => e.target.select()}
          />
          <button onClick={copyLink} className="text-stone-300 hover:text-white p-1.5 rounded hover:bg-white/5 transition-colors">
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          </button>
          <button onClick={onDeleteLink} className="text-xs text-red-400 hover:text-red-300 px-2 py-1 rounded hover:bg-red-500/10 transition-colors">
            Entfernen
          </button>
        </div>
      )}

      {showPassword && gallery.protected && (
        <div className="w-full flex items-center gap-2 bg-white/[0.02] border border-white/5 rounded-lg p-3">
          {gallery.password ? (
            <>
              <input
                readOnly
                value={gallery.password}
                className="flex-1 bg-transparent text-xs text-stone-300 outline-none font-mono"
                onFocus={(e) => e.target.select()}
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(gallery.password!);
                  setCopiedPassword(true);
                  setTimeout(() => setCopiedPassword(false), 2000);
                }}
                className="text-stone-300 hover:text-white p-1.5 rounded hover:bg-white/5 transition-colors"
              >
                {copiedPassword ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </>
          ) : (
            <p className="flex-1 text-xs text-stone-500">
              Kein gespeichertes Passwort — wurde vor dieser Funktion gesetzt. Einmal neu setzen
              (Bearbeiten → Passwortschutz), um es hier anzeigen zu können.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ActionBtn({
  label,
  onClick,
  danger,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-xs px-3 py-1.5 rounded-md border whitespace-nowrap transition-colors ${
        danger
          ? 'border-red-500/20 text-red-400 hover:bg-red-500/10'
          : 'border-white/10 text-stone-300 hover:bg-white/5'
      }`}
    >
      {label}
    </button>
  );
}
