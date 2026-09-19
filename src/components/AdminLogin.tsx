import { useEffect, useState } from 'react';
import { authApi, siteSettingsApi } from '@/lib/api';
import { ArrowLeft } from 'lucide-react';

type Route = 'portfolio' | 'galleries' | 'about' | 'admin';

// Used until site_settings.logo_url loads -- the shipped krause.productions logo.
const DEFAULT_LOGO_URL = '/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png';

export function AdminLogin({
  navigate,
  onLoggedIn,
}: {
  navigate: (r: Route) => void;
  onLoggedIn: () => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');

  useEffect(() => {
    siteSettingsApi.get().then((s) => setLogoUrl(s?.logo_url ?? '')).catch(() => {});
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await authApi.login(username, password);
      onLoggedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-stone-100 flex items-center justify-center px-6">
      <div className="max-w-md w-full">
        <button
          onClick={() => navigate('portfolio')}
          className="flex items-center gap-2 text-sm text-stone-400 hover:text-stone-200 mb-8 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Zurück zum Portal
        </button>

        <div className="mb-8 text-center">
          <img
            src={logoUrl || DEFAULT_LOGO_URL}
            alt="krause.productions"
            className="h-12 w-auto brightness-0 invert mx-auto mb-4"
          />
          <h1 className="text-2xl font-light tracking-wide">Admin-Bereich</h1>
          <p className="text-sm text-stone-500 mt-1">Anmeldung für krause.productions</p>
        </div>

        <form onSubmit={submit} className="space-y-4 bg-white/[0.03] border border-white/10 rounded-2xl p-8">
          <div>
            <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Benutzername</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              className="w-full bg-transparent border border-white/15 rounded-lg px-4 py-2.5 focus:border-stone-400 focus:outline-none transition-colors"
            />
          </div>
          <div>
            <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">Passwort</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              className="w-full bg-transparent border border-white/15 rounded-lg px-4 py-2.5 focus:border-stone-400 focus:outline-none transition-colors"
            />
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-stone-100 text-stone-900 rounded-lg py-3 font-medium tracking-wide hover:bg-white transition-colors disabled:opacity-50"
          >
            {loading ? 'Lade …' : 'Anmelden'}
          </button>
        </form>
      </div>
    </div>
  );
}
