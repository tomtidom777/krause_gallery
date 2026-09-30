import { useEffect, useState } from 'react';
import { adminActivityApi } from '@/lib/api';
import type { ActivityEvent } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Bell, Download, RefreshCw, Trash2, Unlock } from 'lucide-react';

export function AdminActivity() {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');

  const refresh = async () => {
    setRefreshing(true);
    setError('');
    try {
      setEvents(await adminActivityApi.list());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Laden fehlgeschlagen.');
    }
    setRefreshing(false);
  };

  useEffect(() => {
    setLoading(true);
    refresh().finally(() => setLoading(false));
  }, []);

  const clear = async () => {
    if (!confirm('Aktivitätsverlauf wirklich leeren? Das kann nicht rückgängig gemacht werden.')) return;
    setClearing(true);
    try {
      await adminActivityApi.clear();
      setEvents([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Leeren fehlgeschlagen.');
    }
    setClearing(false);
  };

  return (
    <div className="max-w-2xl">
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-light tracking-tight">Aktivität</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={refresh}
            disabled={refreshing}
            className="flex items-center gap-1.5 text-xs text-stone-400 hover:text-stone-200 px-3 py-1.5 rounded-md transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Aktualisieren
          </button>
          {events.length > 0 && (
            <button
              onClick={clear}
              disabled={clearing}
              className="flex items-center gap-1.5 text-xs border border-red-500/20 text-red-400 hover:bg-red-500/10 px-3 py-1.5 rounded-md transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" /> {clearing ? 'Leert …' : 'Leeren'}
            </button>
          )}
        </div>
      </div>
      <p className="text-sm text-stone-500 mb-6 leading-relaxed">
        Zeigt, welche Dateien zuletzt heruntergeladen wurden und wann sich jemand mit einem Passwort in
        eine geschützte Galerie eingeloggt hat — ohne Besucherdaten: keine IP-Adressen, keine Cookies,
        keine sonstigen personenbezogenen Angaben, nur was passiert ist und wann. Beim Herunterladen kann
        die Person freiwillig ihren Namen angeben (oder das überspringen) — falls angegeben, wird er hier
        angezeigt. Die letzten 500 Ereignisse werden aufbewahrt.
      </p>

      {error && <p className="text-sm text-red-400 mb-4">{error}</p>}

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 bg-white/5 animate-pulse rounded-lg" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center py-16 border border-white/5 rounded-xl bg-white/[0.02]">
          <Bell className="w-6 h-6 text-stone-600 mb-3" />
          <p className="text-stone-500 text-sm">Noch keine Aktivität aufgezeichnet.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {events.map((event) => (
            <div
              key={event.id}
              className="flex items-start gap-3 bg-white/[0.02] border border-white/5 rounded-xl p-4"
            >
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${
                  event.type === 'gallery_unlock' ? 'bg-amber-500/10' : 'bg-emerald-500/10'
                }`}
              >
                {event.type === 'gallery_unlock' ? (
                  <Unlock className="w-4 h-4 text-amber-400" />
                ) : (
                  <Download className="w-4 h-4 text-emerald-400" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-stone-200">
                  {event.type === 'gallery_unlock' ? (
                    <>
                      Galerie <span className="font-medium">„{event.gallery_name || 'Unbekannt'}"</span> wurde
                      mit Passwort entsperrt
                    </>
                  ) : (
                    <>
                      <span className="font-medium">{event.detail || 'Datei'}</span>
                      {event.gallery_name && <> aus „{event.gallery_name}"</>} heruntergeladen
                      {event.visitor_name && (
                        <>
                          {' '}
                          von <span className="font-medium">{event.visitor_name}</span>
                        </>
                      )}
                    </>
                  )}
                </p>
                <p className="text-xs text-stone-500 mt-0.5">{formatDateTime(event.created_at)}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
