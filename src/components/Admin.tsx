import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Session } from '@supabase/supabase-js';
import type { Gallery, GalleryPhoto, PortfolioImage, PortfolioSettings, GalleryLink } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { AdminLogin } from '@/components/AdminLogin';
import { AdminGalleries } from '@/components/AdminGalleries';
import { AdminPhotos } from '@/components/AdminPhotos';
import { AdminPortfolio } from '@/components/AdminPortfolio';
import { AdminGalleryModal } from '@/components/AdminGalleryModal';
import { AdminSiteSettings } from '@/components/AdminSiteSettings';
import { Lock, LogOut, LayoutGrid, Briefcase, Eye, HardDrive, RefreshCw, Home, Link2, Copy, Check } from 'lucide-react';

type Route = 'portfolio' | 'galleries' | 'about' | 'admin';
type Tab = 'galleries' | 'portfolio' | 'drive' | 'site';

export function Admin({
  session,
  authReady,
  navigate,
}: {
  session: Session | null;
  authReady: boolean;
  navigate: (r: Route) => void;
}) {
  const [tab, setTab] = useState<Tab>('galleries');
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingGallery, setEditingGallery] = useState<Gallery | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [managingPhotos, setManagingPhotos] = useState<Gallery | null>(null);
  const [protectedMap, setProtectedMap] = useState<Record<string, boolean>>({});
  const [linkMap, setLinkMap] = useState<Record<string, GalleryLink>>({});
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveChecking, setDriveChecking] = useState(false);

  const fetchGalleries = async () => {
    setLoading(true);
    const { data } = await supabase.from('galleries').select('*').order('date', { ascending: false });
    const list = (data as Gallery[]) ?? [];
    setGalleries(list);
    // Check which galleries have passwords
    const { data: secrets } = await supabase.from('gallery_secrets').select('gallery_id');
    const map: Record<string, boolean> = {};
    (secrets ?? []).forEach((s: { gallery_id: string }) => { map[s.gallery_id] = true; });
    setProtectedMap(map);
    // Load share links
    const { data: links } = await supabase.from('gallery_links').select('*');
    const lmap: Record<string, GalleryLink> = {};
    (links as GalleryLink[] ?? []).forEach((l) => { lmap[l.gallery_id] = l; });
    setLinkMap(lmap);
    setLoading(false);
  };

  useEffect(() => {
    if (!session) return;
    fetchGalleries();
    checkDriveStatus();
  }, [session]);

  const checkDriveStatus = async () => {
    setDriveChecking(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-auth?action=status`, {
        headers: { Authorization: `Bearer ${(await supabase.auth.getSession()).data.session?.access_token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setDriveConnected(data.connected === true);
      }
    } catch { /* ignore */ }
    setDriveChecking(false);
  };

  const connectDrive = () => {
    const redirectUri = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-auth?action=callback`;
    window.location.href = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-auth?action=auth&redirect_uri=${encodeURIComponent(redirectUri)}`;
  };

  const disconnectDrive = async () => {
    if (!confirm('Google Drive wirklich trennen?')) return;
    await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/google-drive-auth?action=disconnect`, {
      headers: { Authorization: `Bearer ${(await supabase.auth.getSession()).data.session?.access_token}` },
    });
    setDriveConnected(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-stone-500">
        <p className="text-sm tracking-wide">Lade …</p>
      </div>
    );
  }

  if (!session) {
    return <AdminLogin navigate={navigate} />;
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    navigate('galleries');
  };

  const togglePublished = async (g: Gallery) => {
    await supabase.from('galleries').update({ published: !g.published }).eq('id', g.id);
    fetchGalleries();
  };

  const deleteGallery = async (g: Gallery) => {
    if (!confirm(`Galerie „${g.name}" wirklich löschen? Alle Fotos werden entfernt.`)) return;
    await supabase.from('galleries').delete().eq('id', g.id);
    fetchGalleries();
  };

  const createShareLink = async (g: Gallery) => {
    const token = crypto.randomUUID();
    const { data } = await supabase
      .from('gallery_links')
      .upsert({ gallery_id: g.id, token }, { onConflict: 'gallery_id' })
      .select('*')
      .single();
    if (data) {
      setLinkMap((m) => ({ ...m, [g.id]: data as GalleryLink }));
    }
  };

  const deleteShareLink = async (g: Gallery) => {
    await supabase.from('gallery_links').delete().eq('gallery_id', g.id);
    setLinkMap((m) => { const next = { ...m }; delete next[g.id]; return next; });
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-stone-100">
      {/* Admin header */}
      <header className="fixed top-0 left-0 right-0 z-40 bg-[#0a0a0a]/90 backdrop-blur-md border-b border-white/5">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png"
              alt="krause.productions"
              className="h-8 w-auto brightness-0 invert"
            />
            <div className="leading-tight">
              <div className="text-[10px] tracking-[0.3em] text-stone-400 uppercase">Admin</div>
              <div className="text-base font-light tracking-[0.15em] uppercase">KRAUSE Gallery</div>
            </div>
          </div>
          <div className="flex items-center gap-6">
            <button
              onClick={() => navigate('galleries')}
              className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1.5 transition-colors"
            >
              <Eye className="w-4 h-4" /> Portal ansehen
            </button>
            <button
              onClick={handleSignOut}
              className="text-xs text-stone-400 hover:text-red-400 flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-4 h-4" /> Abmelden
            </button>
          </div>
        </div>
      </header>

      <main className="pt-20 px-6 lg:px-10 py-10 max-w-7xl mx-auto">
        {/* Tabs */}
        <div className="flex items-center gap-1 mb-8 border-b border-white/5">
          <TabButton active={tab === 'galleries'} onClick={() => setTab('galleries')} icon={<LayoutGrid className="w-4 h-4" />} label="Galerien" />
          <TabButton active={tab === 'portfolio'} onClick={() => setTab('portfolio')} icon={<Briefcase className="w-4 h-4" />} label="Portfolio" />
          <TabButton active={tab === 'drive'} onClick={() => setTab('drive')} icon={<HardDrive className="w-4 h-4" />} label="Google Drive" />
          <TabButton active={tab === 'site'} onClick={() => setTab('site')} icon={<Home className="w-4 h-4" />} label="Startseite" />
        </div>

        {tab === 'galleries' && (
          <>
            <div className="flex items-center justify-between mb-6">
              <h1 className="text-2xl font-light tracking-tight">Galerien verwalten</h1>
              <button
                onClick={() => setShowCreate(true)}
                className="bg-stone-100 text-stone-900 px-5 py-2.5 rounded-lg text-sm font-medium tracking-wide hover:bg-white transition-colors"
              >
                Neue Galerie
              </button>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 bg-white/5 animate-pulse rounded-lg" />
                ))}
              </div>
            ) : galleries.length === 0 ? (
              <p className="text-stone-500 text-sm">Noch keine Galerien vorhanden.</p>
            ) : (
              <div className="space-y-3">
                {galleries.map((g) => (
                  <GalleryRow
                    key={g.id}
                    gallery={g}
                    isProtected={!!protectedMap[g.id]}
                    shareLink={linkMap[g.id] ?? null}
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
      className={`flex items-center gap-2 px-4 py-3 text-sm tracking-wide border-b-2 transition-colors ${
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
  isProtected,
  shareLink,
  onEdit,
  onPhotos,
  onTogglePublished,
  onDelete,
  onCreateLink,
  onDeleteLink,
}: {
  gallery: Gallery;
  isProtected: boolean;
  shareLink: GalleryLink | null;
  onEdit: () => void;
  onPhotos: () => void;
  onTogglePublished: () => void;
  onDelete: () => void;
  onCreateLink: () => void;
  onDeleteLink: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [showLink, setShowLink] = useState(false);

  const shareUrl = shareLink
    ? `${window.location.origin}${window.location.pathname}#gallery/${shareLink.token}`
    : '';

  const copyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    supabase
      .from('gallery_photos')
      .select('id', { count: 'exact', head: true })
      .eq('gallery_id', gallery.id)
      .then(({ count }) => setCount(count ?? 0));
  }, [gallery.id]);

  return (
    <div className="bg-white/[0.02] border border-white/5 rounded-xl p-4 flex flex-col md:flex-row md:items-center gap-4">
      <div className="flex items-center gap-4 flex-1 min-w-0">
        {gallery.cover_url ? (
          <img src={gallery.cover_url} alt="" className="w-16 h-16 rounded-lg object-cover flex-shrink-0" />
        ) : (
          <div className="w-16 h-16 rounded-lg bg-stone-800 flex-shrink-0" />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-medium truncate">{gallery.name}</h3>
            {isProtected && <Lock className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
          </div>
          <p className="text-xs text-stone-400 mt-0.5">
            {formatDate(gallery.date)} · {gallery.venue} · {count ?? '—'} Fotos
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
          onClick={() => { if (shareLink) setShowLink(!showLink); else onCreateLink(); }}
          className="text-xs px-3 py-1.5 rounded-md border border-white/10 text-stone-300 hover:bg-white/5 transition-colors flex items-center gap-1.5"
        >
          <Link2 className="w-3 h-3" /> {shareLink ? 'Link' : 'Link erstellen'}
        </button>
        <ActionBtn label="Löschen" onClick={onDelete} danger />
      </div>

      {showLink && shareLink && (
        <div className="md:col-span-2 flex items-center gap-2 bg-white/[0.02] border border-white/5 rounded-lg p-3">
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
      className={`text-xs px-3 py-1.5 rounded-md border transition-colors ${
        danger
          ? 'border-red-500/20 text-red-400 hover:bg-red-500/10'
          : 'border-white/10 text-stone-300 hover:bg-white/5'
      }`}
    >
      {label}
    </button>
  );
}
