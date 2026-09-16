import { useEffect, useState } from 'react';
import { driveApi, siteSettingsApi } from '@/lib/api';
import { HardDriveDownload, Trash2 } from 'lucide-react';

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function AdminDriveCache() {
  const [quotaMb, setQuotaMb] = useState(5120);
  const [usedBytes, setUsedBytes] = useState(0);
  const [fileCount, setFileCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');

  const refreshStatus = async () => {
    try {
      const status = await driveApi.cacheStatus();
      setUsedBytes(status.usedBytes);
      setFileCount(status.fileCount);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    Promise.all([siteSettingsApi.get(), driveApi.cacheStatus()])
      .then(([settings, status]) => {
        setQuotaMb(settings?.drive_cache_quota_mb ?? 5120);
        setUsedBytes(status.usedBytes);
        setFileCount(status.fileCount);
      })
      .catch(() => { /* ignore */ })
      .finally(() => setLoading(false));
  }, []);

  const saveQuota = async () => {
    setSaving(true);
    setError('');
    try {
      await siteSettingsApi.save({ drive_cache_quota_mb: quotaMb });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    }
    setSaving(false);
  };

  const handleClear = async () => {
    if (!confirm('Zwischenspeicher wirklich leeren? Bilder werden beim nächsten Aufruf neu von Drive geladen.')) return;
    setClearing(true);
    try {
      await driveApi.clearCache();
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Leeren fehlgeschlagen.');
    }
    setClearing(false);
  };

  if (loading) {
    return <div className="mt-4 h-32 bg-white/5 animate-pulse rounded-xl" />;
  }

  const quotaBytes = quotaMb * 1024 * 1024;
  const usedPct = quotaBytes > 0 ? Math.min(100, (usedBytes / quotaBytes) * 100) : 0;

  return (
    <div className="mt-4 bg-white/[0.02] border border-white/10 rounded-xl p-6 space-y-4">
      <div className="flex items-center gap-2 text-sm text-stone-200">
        <HardDriveDownload className="w-4 h-4 text-stone-400" />
        <span>Original-Bilder-Zwischenspeicher</span>
      </div>
      <p className="text-sm text-stone-400 leading-relaxed">
        Vollauflösungs-Bilder aus Drive (Großansicht/Download) werden lokal zwischengespeichert, damit sie
        nicht bei jedem Aufruf neu von Google geladen werden müssen — schneller und zuverlässiger. Bei
        Erreichen des Kontingents werden die am längsten nicht angesehenen Bilder automatisch entfernt.
      </p>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-stone-400">
          <span>{formatBytes(usedBytes)} von {(quotaMb / 1024).toFixed(1)} GB belegt ({fileCount} Bilder)</span>
          <span>{usedPct.toFixed(0)} %</span>
        </div>
        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full bg-stone-300 transition-all" style={{ width: `${usedPct}%` }} />
        </div>
      </div>

      <div>
        <label className="text-xs text-stone-400 tracking-wide uppercase flex items-center justify-between mb-1.5">
          <span>Kontingent</span>
          <span className="text-stone-300 normal-case">{(quotaMb / 1024).toFixed(1)} GB</span>
        </label>
        <input
          type="range"
          min={100}
          max={51200}
          step={100}
          value={quotaMb}
          onChange={(e) => setQuotaMb(Number(e.target.value))}
          className="w-full accent-stone-300"
        />
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="flex items-center gap-3">
        <button
          onClick={saveQuota}
          disabled={saving}
          className="bg-stone-100 text-stone-900 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white transition-colors disabled:opacity-50"
        >
          {saving ? 'Speichert …' : saved ? 'Gespeichert ✓' : 'Kontingent speichern'}
        </button>
        <button
          onClick={handleClear}
          disabled={clearing}
          className="flex items-center gap-1.5 border border-red-500/20 text-red-400 px-4 py-2 rounded-lg text-sm hover:bg-red-500/10 transition-colors disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" /> {clearing ? 'Leert …' : 'Zwischenspeicher leeren'}
        </button>
      </div>
    </div>
  );
}
