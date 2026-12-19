import { useEffect, useState } from 'react';
import { Lock, Heart, Menu, X, ArrowRight, Instagram, Mail, Phone, MapPin, MessageCircle } from 'lucide-react';
import { ApiError, galleriesApi, siteSettingsApi, portfolioApi } from '@/lib/api';
import type { Gallery, SiteSettings } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { GalleryView } from '@/components/GalleryView';
import { PortfolioSection } from '@/components/PortfolioSection';
import { FavoritesView } from '@/components/FavoritesView';
import { CoverBanner } from '@/components/CoverBanner';

type Route = 'home' | 'portfolio' | 'galleries' | 'about' | 'admin' | 'gallery' | 'impressum' | 'datenschutz';

// Used until site_settings.logo_url loads (or if it's still empty on an
// older database) — the shipped krause.productions logo.
const DEFAULT_LOGO_URL = '/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png';

// WhatsApp deep links use digits only (no "+", spaces, dashes, ...).
function whatsAppLink(number: string): string {
  return `https://wa.me/${number.replace(/[^0-9]/g, '')}`;
}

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
  const [directExpired, setDirectExpired] = useState(false);

  const fetchGalleries = async () => {
    setLoading(true);
    try {
      setGalleries(await galleriesApi.list());
    } catch {
      setGalleries([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchGalleries();
    siteSettingsApi.get().then(setSiteSettings).catch(() => setSiteSettings(null));
  }, []);

  useEffect(() => {
    if (route !== 'gallery' || !galleryToken) {
      setDirectGallery(null);
      return;
    }
    setDirectLoading(true);
    setDirectExpired(false);
    galleriesApi
      .byShareToken(galleryToken)
      .then((g) => setDirectGallery(g))
      .catch((err) => {
        setDirectGallery(null);
        setDirectExpired(err instanceof ApiError && err.status === 410);
      })
      .finally(() => setDirectLoading(false));
  }, [route, galleryToken]);

  const navItems: { key: Route; label: string }[] = [
    { key: 'home', label: 'Home' },
    { key: 'portfolio', label: 'Portfolio' },
    { key: 'galleries', label: 'Galerien' },
    { key: 'about', label: 'Kontakt' },
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-stone-100">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-40 border-b border-white/5">
        <div className="bg-[#0a0a0a]/85 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-6 lg:px-10 h-20 flex items-center justify-between">
            <button onClick={() => navigate('home')} className="flex items-center gap-3 group">
              <img
                src={siteSettings?.logo_url || DEFAULT_LOGO_URL}
                alt="krause.productions"
                className="h-9 w-auto brightness-0 invert"
              />
              <div className="hidden sm:block leading-tight text-left">
                <div className="text-xl font-light tracking-[0.2em] uppercase">krause.productions</div>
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
        </div>

        {menuOpen && (
          <div className="md:hidden bg-[#0a0a0a] border-t border-white/5 px-6 py-4 space-y-3">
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
        {route === 'home' && <HomeSection settings={siteSettings} navigate={navigate} />}
        {route === 'portfolio' && <PortfolioSection />}
        {route === 'about' && <AboutSection settings={siteSettings} />}
        {route === 'impressum' && <ImpressumSection settings={siteSettings} />}
        {route === 'datenschutz' && <DatenschutzSection settings={siteSettings} />}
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
                  <h2 className="text-2xl font-light mb-2">
                    {directExpired ? 'Galerie abgelaufen' : 'Galerie nicht gefunden'}
                  </h2>
                  <p className="text-stone-400 text-sm mb-6 max-w-sm mx-auto">
                    {directExpired
                      ? 'Diese Galerie ist nicht mehr online. Falls du die Fotos noch brauchst, melde dich gern über die Kontakt-Seite.'
                      : 'Dieser Link ist nicht mehr gültig.'}
                  </p>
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
              src={siteSettings?.logo_url || DEFAULT_LOGO_URL}
              alt="krause.productions"
              className="h-7 w-auto brightness-0 invert opacity-60"
            />
            <span className="text-xs text-stone-500 tracking-widest uppercase">krause.productions</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-stone-500">
            <button onClick={() => navigate('home')} className="hover:text-stone-300">Home</button>
            <button onClick={() => navigate('galleries')} className="hover:text-stone-300">Galerien</button>
            <button onClick={() => navigate('portfolio')} className="hover:text-stone-300">Portfolio</button>
            <button onClick={() => navigate('about')} className="hover:text-stone-300">Kontakt</button>
            <button onClick={() => navigate('impressum')} className="hover:text-stone-300">Impressum</button>
            <button onClick={() => navigate('datenschutz')} className="hover:text-stone-300">Datenschutz</button>
            <button onClick={() => navigate('admin')} className="hover:text-stone-300">Admin</button>
          </div>
        </div>
      </footer>

      {showFavorites && <FavoritesView onClose={() => setShowFavorites(false)} />}
    </div>
  );
}

function GalleryCard({ gallery, onOpen }: { gallery: Gallery; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="group text-left relative overflow-hidden rounded-lg bg-white/[0.02] border border-white/5 hover:border-white/20 transition-all duration-500"
    >
      <div className="aspect-[4/5] overflow-hidden relative">
        {gallery.display_cover_url ? (
          <img
            src={gallery.display_cover_url}
            alt={gallery.name}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
          />
        ) : (
          <CoverBanner
            name={gallery.name}
            venue={gallery.venue}
            date={gallery.date}
            className="w-full h-full"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
        {gallery.photo_count !== undefined && (
          <div className="absolute top-4 right-4">
            <div className="bg-black/60 backdrop-blur-sm px-3 py-1 rounded-full text-xs text-stone-200">
              {gallery.photo_count ?? '—'} {gallery.photo_count === 1 ? 'Datei' : 'Dateien'}
            </div>
          </div>
        )}
      </div>
      <div className="absolute bottom-0 left-0 right-0 p-6">
        <div className="flex items-center gap-2 mb-1">
          {gallery.protected && (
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

function HomeSection({ settings, navigate }: { settings: SiteSettings | null; navigate: (r: Route) => void }) {
  const s = settings;
  const [portfolioCount, setPortfolioCount] = useState<number | null>(null);
  const [portfolioThumb, setPortfolioThumb] = useState<string | null>(null);
  const [galleryCount, setGalleryCount] = useState<number | null>(null);

  useEffect(() => {
    portfolioApi
      .get()
      .then(({ images }) => {
        setPortfolioCount(images.length);
        // First entry with a real image (audio/video may point at the media file itself).
        const thumb = images.find(
          (i) => i.media_type === 'photo' || (i.image_url && i.image_url !== i.video_url),
        );
        setPortfolioThumb(thumb?.image_url ?? null);
      })
      .catch(() => {
        setPortfolioCount(0);
        setPortfolioThumb(null);
      });
    galleriesApi
      .list()
      .then((galleries) => setGalleryCount(galleries.length))
      .catch(() => setGalleryCount(0));
  }, []);

  const instagramHandle = s?.about_instagram
    ? s.about_instagram.replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '')
    : '';
  const taglineLines = (s?.home_tagline ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

  return (
    <section className="px-6 py-16 max-w-lg mx-auto text-center">
      <img
        src={s?.logo_url || DEFAULT_LOGO_URL}
        alt="krause.productions"
        className="h-16 w-auto mx-auto mb-6 brightness-0 invert"
      />
      <h1 className="text-4xl font-light tracking-tight mb-2">krause.productions</h1>
      {s?.home_name && <p className="text-stone-400 text-sm tracking-wide mb-1">{s.home_name}</p>}
      {s?.home_location && (
        <p className="flex items-center justify-center gap-1 text-stone-500 text-xs tracking-wide mb-6">
          <MapPin className="w-3 h-3" /> {s.home_location}
        </p>
      )}

      {(s?.about_email || s?.about_phone || s?.about_whatsapp) && (
        <button
          onClick={() => navigate('about')}
          className="w-full flex items-center gap-4 bg-white/[0.03] border border-white/10 rounded-xl p-4 hover:border-white/20 transition-all text-left mb-10"
        >
          <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center flex-shrink-0">
            <Mail className="w-4 h-4 text-stone-300" />
          </div>
          <div className="flex-1">
            <p className="text-stone-100 text-sm font-medium">Kontakt</p>
            <p className="text-stone-500 text-xs">E-Mail, Telefon, WhatsApp</p>
          </div>
          <ArrowRight className="w-4 h-4 text-stone-500 flex-shrink-0" />
        </button>
      )}

      {taglineLines.length > 0 && (
        <>
          <div className="border-t border-white/10 mb-8" />
          <div className="space-y-1.5 mb-8">
            {taglineLines.map((line, i) => (
              <p key={i} className="text-stone-300 text-sm">{line}</p>
            ))}
          </div>
        </>
      )}

      <div className="border-t border-white/10 mb-8" />

      <button
        onClick={() => navigate('portfolio')}
        className="w-full flex items-center gap-4 bg-white/[0.03] border border-white/10 rounded-xl p-4 hover:border-white/20 transition-all text-left mb-3"
      >
        <span className="text-xs text-stone-500 font-mono">01</span>
        <div className="flex-1">
          <p className="text-stone-100 text-sm font-medium">Portfolio</p>
          <p className="text-stone-500 text-xs">{portfolioCount ?? '…'} Items</p>
        </div>
        {portfolioThumb && (
          <img src={portfolioThumb} alt="" className="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
        )}
      </button>

      <button
        onClick={() => navigate('galleries')}
        className="w-full flex items-center gap-4 bg-white/[0.03] border border-white/10 rounded-xl p-4 hover:border-white/20 transition-all text-left mb-10"
      >
        <span className="text-xs text-stone-500 font-mono">02</span>
        <div className="flex-1">
          <p className="text-stone-100 text-sm font-medium">Galerien</p>
          <p className="text-stone-500 text-xs">{galleryCount ?? '…'} Galerien</p>
        </div>
        <div className="w-12 h-12 rounded-lg bg-white/5 flex items-center justify-center flex-shrink-0">
          <span className="text-stone-300 text-lg font-light tracking-wide">G</span>
        </div>
      </button>

      {s?.about_instagram && (
        <>
          <p className="text-xs text-stone-500 tracking-widest uppercase mb-3">Find me</p>
          <a
            href={s.about_instagram}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 bg-gradient-to-r from-purple-600 via-pink-600 to-orange-500 rounded-xl p-4 hover:opacity-90 transition-opacity"
          >
            <div className="w-10 h-10 rounded-lg bg-white/15 flex items-center justify-center flex-shrink-0">
              <Instagram className="w-5 h-5 text-white" />
            </div>
            <div className="flex-1 text-left">
              <p className="text-[10px] text-white/70 tracking-widest uppercase">Instagram</p>
              <p className="text-white text-sm font-medium">@{instagramHandle}</p>
            </div>
            <span className="text-xs text-white bg-white/20 rounded-full px-3 py-1 flex-shrink-0">Follow</span>
          </a>
        </>
      )}
    </section>
  );
}

function ImpressumSection({ settings }: { settings: SiteSettings | null }) {
  const text = settings?.impressum_text ?? '';
  return (
    <section className="px-6 lg:px-10 py-24 max-w-3xl mx-auto">
      <h1 className="text-3xl md:text-4xl font-light tracking-tight mb-8">Impressum</h1>
      {text ? (
        <p className="text-stone-300 text-sm leading-relaxed whitespace-pre-wrap">{text}</p>
      ) : (
        <p className="text-stone-500 text-sm">Noch kein Impressum hinterlegt.</p>
      )}
    </section>
  );
}

function DatenschutzSection({ settings }: { settings: SiteSettings | null }) {
  const text = settings?.datenschutz_text ?? '';
  return (
    <section className="px-6 lg:px-10 py-24 max-w-3xl mx-auto">
      <h1 className="text-3xl md:text-4xl font-light tracking-tight mb-8">Datenschutzerklärung</h1>
      {text ? (
        <p className="text-stone-300 text-sm leading-relaxed whitespace-pre-wrap">{text}</p>
      ) : (
        <p className="text-stone-500 text-sm">Noch keine Datenschutzerklärung hinterlegt.</p>
      )}
    </section>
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

        {s?.about_whatsapp && (
          <a
            href={whatsAppLink(s.about_whatsapp)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-4 bg-white/[0.03] border border-white/10 rounded-xl p-5 hover:border-white/20 transition-all group"
          >
            <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-white/10 transition-colors">
              <MessageCircle className="w-5 h-5 text-stone-300" />
            </div>
            <div>
              <p className="text-xs text-stone-500 tracking-wide uppercase mb-0.5">WhatsApp</p>
              <p className="text-stone-200 text-sm">{whatsAppLink(s.about_whatsapp).replace(/^https?:\/\//, '')}</p>
            </div>
          </a>
        )}
      </div>
    </section>
  );
}
