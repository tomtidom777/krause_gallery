import { useEffect, useState } from 'react';
import { authApi } from '@/lib/api';
import { Portal } from '@/components/Portal';
import { Admin } from '@/components/Admin';

type Route = 'portfolio' | 'galleries' | 'about' | 'admin' | 'gallery' | 'impressum';

export default function App() {
  const [route, setRoute] = useState<Route>('portfolio');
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

  const [galleryToken, setGalleryToken] = useState<string | null>(null);
  const hash = window.location.hash.replace('#', '');
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.replace('#', '');
      if (h === 'admin' || h === 'portfolio' || h === 'galleries' || h === 'about' || h === 'impressum') {
        setRoute(h);
        setGalleryToken(null);
      } else if (h.startsWith('gallery/')) {
        setGalleryToken(h.slice('gallery/'.length));
        setRoute('gallery');
      }
    };
    window.addEventListener('hashchange', onHash);
    if (hash === 'admin' || hash === 'portfolio' || hash === 'galleries' || hash === 'about' || hash === 'impressum') {
      setRoute(hash);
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
