import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ArrowLeft } from 'lucide-react';

type Route = 'portfolio' | 'galleries' | 'about' | 'admin';

export function AdminLogin({ navigate }: { navigate: (r: Route) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'login' | 'signup'>('login');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
    } else {
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) setError(error.message);
      else setError('Konto erstellt. Du kannst dich jetzt anmelden.');
      setMode('login');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-stone-100 flex items-center justify-center px-6">
      <div className="max-w-md w-full">
        <button
          onClick={() => navigate('galleries')}
          className="flex items-center gap-2 text-sm text-stone-400 hover:text-stone-200 mb-8 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Zurück zum Portal
        </button>

        <div className="mb-8 text-center">
          <img
            src="/assets/images/WhatsApp_Image_2026-09-08_at_21.28.09-removebg-preview_(1).png"
            alt="krause.productions"
            className="h-12 w-auto brightness-0 invert mx-auto mb-4"
          />
          <h1 className="text-2xl font-light tracking-wide">Admin-Bereich</h1>
          <p className="text-sm text-stone-500 mt-1">Anmeldung für krause.productions</p>
        </div>

        <form onSubmit={submit} className="space-y-4 bg-white/[0.03] border border-white/10 rounded-2xl p-8">
          <div>
            <label className="text-xs text-stone-400 tracking-wide uppercase block mb-1.5">E-Mail</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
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
            {loading ? 'Lade …' : mode === 'login' ? 'Anmelden' : 'Konto erstellen'}
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
            className="w-full text-xs text-stone-400 hover:text-stone-200 transition-colors"
          >
            {mode === 'login' ? 'Noch kein Konto? Jetzt erstellen' : 'Schon ein Konto? Zum Login'}
          </button>
        </form>
      </div>
    </div>
  );
}
