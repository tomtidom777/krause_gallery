import { useEffect, useState } from 'react';
import { Lock, Heart, Menu, X, ArrowRight, Instagram, Mail, Phone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Gallery, SiteSettings } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { GalleryView } from '@/components/GalleryView';
import { PortfolioSection } from '@/components/PortfolioSection';
import { FavoritesView } from '@/components/FavoritesView';

type Route = 'portfolio' | 'galleries' | 'about' | 'admin' | 'gallery';

export function Portal({
  route,
  navigate,
  galleryToken,
}: {
  route: Route;
  navigate: (r: Route) => void;
  galleryToken?: string | null;
}) {
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedGallery, setSelectedGallery] = useState<Gallery | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);
  const [directGallery, setDirectGallery] = useState<Gallery | null>(null);
  const [directLoading, setDirectLoading] = useState(false);

  const fetchGalleries = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('galleries')
      .select('*')
      .eq('published', true)
      .order('date', { ascending: false });
    setGalleries((data as Gallery[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    fetchGalleries();
    supabase
      .from('site_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
      .then(({ data }) => setSiteSettings((data as SiteSettings) ?? null));
  }, []);

  useEffect(() => {
    if (route !== 'gallery' || !galleryToken) {
      setDirectGallery(null);
      return;
    }
    setDirectLoading(true);
    supabase
      .from('gallery_links')
      .select('gallery_id')
      .eq('token', galleryToken)
      .maybeSingle()
      .then(({ data: link }) => {
        if (!link) { setDirectGallery(null); setDirectLoading(false); return; }
        supabase
          .from('galleries')
          .select('*')
          .eq('id', link.gallery_id)
          .maybeSingle()
          .then(({ data: g }) => {
            setDirectGallery((g as Gallery) ?? null);
            setDirectLoading(false);
          });
      });
  }, [route, galleryToken]);

  const navItems: { key: Route; label: string }[] = [
    { key: 'portfolio', label: 'Portfolio' },
    { key: 'galleries', label: 'Galerien' },
    { key: 'about', label: 'Kontakt' },
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-stone-100">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-40 bg-[#0a0a0a]/85 backdrop-blur-md border-b border-white/5">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 h-20 flex items-center justify-between">
          <button onClick={() => navigate('galleries')} className="flex items-center gap-3 group">
            <img
              src="/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png"
              alt="krause.productions"
              className="h-9 w-auto brightness-0 invert"
            />
            <div className="hidden sm:block leading-tight text-left">
              <div className="text-[11px] tracking-[0.3em] text-stone-400 uppercase">krause.productions</div>
              <div className="text-lg font-light tracking-[0.2em] uppercase">Gallery</div>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-10">
            {navItems.map((n) => (
              <button
                key={n.key}
                onClick={() => navigate(n.key)}
                className={`text-sm tracking-[0.15em] uppercase transition-colors ${
                  route === n.key ? 'text-white' : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {n.label}
              </button>
            ))}
            <button
              onClick={() => setShowFavorites(true)}
              className="text-stone-400 hover:text-stone-200 transition-colors"
              aria-label="Favoriten"
            >
              <Heart className="w-5 h-5" />
            </button>
          </nav>

          <button
            className="md:hidden text-stone-200"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Menü"
          >
            {menuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>

        {menuOpen && (
          <div className="md:hidden border-t border-white/5 px-6 py-4 space-y-3">
            {navItems.map((n) => (
              <button
                key={n.key}
                onClick={() => {
                  navigate(n.key);
                  setMenuOpen(false);
                }}
                className="block text-sm tracking-[0.15em] uppercase text-stone-300 hover:text-white"
              >
                {n.label}
              </button>
            ))}
            <button
              onClick={() => {
                setShowFavorites(true);
                setMenuOpen(false);
              }}
              className="flex items-center gap-2 text-sm tracking-[0.15em] uppercase text-stone-300"
            >
              <Heart className="w-4 h-4" /> Favoriten
            </button>
          </div>
        )}
      </header>

      {/* Content */}
      <main className="pt-20">
        {route === 'portfolio' && <PortfolioSection />}
        {route === 'about' && <AboutSection settings={siteSettings} />}
        {route === 'gallery' && (
          <>
            {directLoading ? (
              <section className="min-h-[80vh] flex items-center justify-center px-6">
                <p className="text-stone-500 text-sm">Lade …</p>
              </section>
            ) : directGallery ? (
              <GalleryView
                gallery={directGallery}
                onBack={() => navigate('galleries')}
              />
            ) : (
              <section className="min-h-[80vh] flex items-center justify-center px-6">
                <div className="text-center">
                  <h2 className="text-2xl font-light mb-2">Galerie nicht gefunden</h2>
                  <p className="text-stone-400 text-sm mb-6">Dieser Link ist nicht mehr gültig.</p>
                  <button
                    onClick={() => navigate('galleries')}
                    className="text-stone-200 hover:text-white text-sm underline"
                  >
                    Zu allen Galerien
                  </button>
                </div>
              </section>
            )}
          </>
        )}
        {route === 'galleries' && (
          <>
            {selectedGallery ? (
              <GalleryView
                gallery={selectedGallery}
                onBack={() => setSelectedGallery(null)}
              />
            ) : (
              <section className="px-6 lg:px-10 py-16 max-w-7xl mx-auto">
                <div className="mb-12">
                  <h1 className="text-3xl md:text-5xl font-light tracking-tight mb-3">
                    {siteSettings?.hero_title ?? 'Galerien'}
                  </h1>
                  <p className="text-stone-400 text-sm tracking-wide">
                    {siteSettings?.hero_subtitle ?? 'Alle veröffentlichten Aufträge — zum Ansehen und Herunterladen.'}
                  </p>
                </div>

                {loading ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="aspect-[4/5] bg-white/5 animate-pulse rounded-lg" />
                  ))}
                  </div>
                ) : galleries.length === 0 ? (
                  <p className="text-stone-500 text-sm">Aktuell sind keine Galerien veröffentlicht.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                    {galleries.map((g) => (
                      <GalleryCard key={g.id} gallery={g} onOpen={() => setSelectedGallery(g)} />
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-white/5 px-6 lg:px-10 py-10 mt-20">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png"
              alt="krause.productions"
              className="h-7 w-auto brightness-0 invert opacity-60"
            />
            <span className="text-xs text-stone-500 tracking-widest uppercase">krause.productions</span>
          </div>
          <div className="flex items-center gap-6 text-xs text-stone-500">
            <button onClick={() => navigate('galleries')} className="hover:text-stone-300">Galerien</button>
            <button onClick={() => navigate('portfolio')} className="hover:text-stone-300">Portfolio</button>
            <button onClick={() => navigate('about')} className="hover:text-stone-300">Kontakt</button>
            <button onClick={() => navigate('admin')} className="hover:text-stone-300">Admin</button>
          </div>
        </div>
      </footer>

      {showFavorites && <FavoritesView onClose={() => setShowFavorites(false)} />}
    </div>
  );
}

function GalleryCard({ gallery, onOpen }: { gallery: Gallery; onOpen: () => void }) {
  const [photoCount, setPhotoCount] = useState<number | null>(null);
  const [isProtected, setIsProtected] = useState(false);

  useEffect(() => {
    supabase
      .from('gallery_photos')
      .select('id', { count: 'exact', head: true })
      .eq('gallery_id', gallery.id)
      .then(({ count }) => setPhotoCount(count ?? 0));
    supabase
      .from('gallery_secrets')
      .select('gallery_id')
      .eq('gallery_id', gallery.id)
      .maybeSingle()
      .then(({ data }) => setIsProtected(!!data));
  }, [gallery.id]);

  return (
    <button
      onClick={onOpen}
      className="group text-left relative overflow-hidden rounded-lg bg-white/[0.02] border border-white/5 hover:border-white/20 transition-all duration-500"
    >
      <div className="aspect-[4/5] overflow-hidden relative">
        {gallery.cover_url ? (
          <img
            src={gallery.cover_url}
            alt={gallery.name}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
          />
        ) : (
          <div className="w-full h-full bg-stone-900 flex items-center justify-center">
            <span className="text-stone-600 text-xs">Kein Titelbild</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
        {gallery.cover_url && (
          <div className="absolute top-4 right-4">
            <div className="bg-black/60 backdrop-blur-sm px-3 py-1 rounded-full text-xs text-stone-200">
              {photoCount ?? '—'} Fotos
            </div>
          </div>
        )}
      </div>
      <div className="absolute bottom-0 left-0 right-0 p-6">
        <div className="flex items-center gap-2 mb-1">
          {isProtected && (
            <Lock className="w-3.5 h-3.5 text-amber-400" />
          )}
          <h3 className="text-xl font-light tracking-wide text-white">{gallery.name}</h3>
        </div>
        <p className="text-xs text-stone-400 tracking-wide mb-2">
          {formatDate(gallery.date)} · {gallery.venue}
        </p>
        <p className="text-sm text-stone-300 line-clamp-2 mb-3">{gallery.description}</p>
        <div className="flex items-center gap-1 text-xs text-stone-400 group-hover:text-white transition-colors">
          <span>Galerie ansehen</span>
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
        </div>
      </div>
    </button>
  );
}

function AboutSection({ settings }: { settings: SiteSettings | null }) {
  const s = settings;
  const instagramHandle = (s?.about_instagram ?? 'https://instagram.com/krause.produkctions')
    .replace(/^https?:\/\/(www\.)?instagram\.com\//, '')
    .replace(/\/$/, '');

  return (
    <section className="px-6 lg:px-10 py-24 max-w-3xl mx-auto">
      <h1 className="text-3xl md:text-4xl font-light tracking-tight mb-3">
        {s?.about_title ?? 'Kontakt'}
      </h1>
      <p className="text-stone-400 text-sm tracking-wide mb-12">
        {s?.about_subtitle ?? 'Fragen, Buchungen oder Anfragen — melde dich jederzeit.'}
      </p>

      <div className="space-y-4">
        <a
          href={s?.about_instagram ?? 'https://instagram.com/krause.produkctions'}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-4 bg-white/[0.03] border border-white/10 rounded-xl p-5 hover:border-white/20 transition-all group"
        >
          <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-white/10 transition-colors">
            <Instagram className="w-5 h-5 text-stone-300" />
          </div>
          <div>
            <p className="text-xs text-stone-500 tracking-wide uppercase mb-0.5">Instagram</p>
            <p className="text-stone-200 text-sm">@{instagramHandle}</p>
          </div>
        </a>

        <a
          href={`mailto:${s?.about_email ?? 'tom.krause.email@gmx.de'}`}
          className="flex items-center gap-4 bg-white/[0.03] border border-white/10 rounded-xl p-5 hover:border-white/20 transition-all group"
        >
          <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-white/10 transition-colors">
            <Mail className="w-5 h-5 text-stone-300" />
          </div>
          <div>
            <p className="text-xs text-stone-500 tracking-wide uppercase mb-0.5">E-Mail</p>
            <p className="text-stone-200 text-sm">{s?.about_email ?? 'tom.krause.email@gmx.de'}</p>
          </div>
        </a>

        <a
          href={`tel:${s?.about_phone ?? '+4917630151913'}`}
          className="flex items-center gap-4 bg-white/[0.03] border border-white/10 rounded-xl p-5 hover:border-white/20 transition-all group"
        >
          <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-white/10 transition-colors">
            <Phone className="w-5 h-5 text-stone-300" />
          </div>
          <div>
            <p className="text-xs text-stone-500 tracking-wide uppercase mb-0.5">Telefon</p>
            <p className="text-stone-200 text-sm">{(s?.about_phone ?? '+4917630151913').replace(/^\+49/, '0')}</p>
          </div>
        </a>
      </div>
    </section>
  );
}
