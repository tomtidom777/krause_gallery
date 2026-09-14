import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Session } from '@supabase/supabase-js';
import { Portal } from '@/components/Portal';
import { Admin } from '@/components/Admin';

type Route = 'portfolio' | 'galleries' | 'about' | 'admin' | 'gallery';

export default function App() {
  const [route, setRoute] = useState<Route>('portfolio');
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const [galleryToken, setGalleryToken] = useState<string | null>(null);
  const hash = window.location.hash.replace('#', '');
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.replace('#', '');
      if (h === 'admin' || h === 'portfolio' || h === 'galleries' || h === 'about') {
        setRoute(h);
        setGalleryToken(null);
      } else if (h.startsWith('gallery/')) {
        setGalleryToken(h.slice('gallery/'.length));
        setRoute('gallery');
      }
    };
    window.addEventListener('hashchange', onHash);
    if (hash === 'admin' || hash === 'portfolio' || hash === 'galleries' || hash === 'about') {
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
    return <Admin session={session} authReady={authReady} navigate={navigate} />;
  }
  return <Portal route={route} navigate={navigate} galleryToken={galleryToken} />;
}
