import { useEffect, useState } from 'react';
import { authApi, siteSettingsApi } from '@/lib/api';
import { Portal } from '@/components/Portal';
import { Admin } from '@/components/Admin';
import { applyFavicon } from '@/lib/favicon';

type Route = 'home' | 'portfolio' | 'galleries' | 'about' | 'admin' | 'gallery' | 'impressum' | 'datenschutz';

const KNOWN_ROUTES: Route[] = ['home', 'admin', 'portfolio', 'galleries', 'about', 'impressum', 'datenschutz'];

export default function App() {
  const [route, setRoute] = useState<Route>('home');
  const [authenticated, setAuthenticated] = useState(false);
  const [authReady, setAuthReady] = useState(false);

  const refreshSession = () => {
    authApi
      .session()
      .then(({ authenticated: isAuthed }) => setAuthenticated(isAuthed))
      .catch(() => setAuthenticated(false))
      .finally(() => setAuthReady(true));
  };

  useEffect(() => {
    refreshSession();
  }, []);

  useEffect(() => {
    siteSettingsApi
      .get()
      .then((s) => {
        if (s?.favicon_url) applyFavicon(s.favicon_url);
        if (s?.site_title) document.title = s.site_title;
      })
      .catch(() => {});
  }, []);

  const [galleryToken, setGalleryToken] = useState<string | null>(null);
  const hash = window.location.hash.replace('#', '');
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.replace('#', '');
      if (KNOWN_ROUTES.includes(h as Route)) {
        setRoute(h as Route);
        setGalleryToken(null);
      } else if (h.startsWith('gallery/')) {
        setGalleryToken(h.slice('gallery/'.length));
        setRoute('gallery');
      }
    };
    window.addEventListener('hashchange', onHash);
    if (KNOWN_ROUTES.includes(hash as Route)) {
      setRoute(hash as Route);
    } else if (hash.startsWith('gallery/')) {
      setGalleryToken(hash.slice('gallery/'.length));
      setRoute('gallery');
    }
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (r: Route) => {
    window.location.hash = r;
    setRoute(r);
  };

  if (route === 'admin') {
    return (
      <Admin
        authenticated={authenticated}
        authReady={authReady}
        onAuthChange={refreshSession}
        navigate={navigate}
      />
    );
  }
  return <Portal route={route} navigate={navigate} galleryToken={galleryToken} />;
}
