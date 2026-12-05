import { useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronsUp, GripVertical, Lock, EyeOff } from 'lucide-react';
import { adminGalleriesApi } from '@/lib/api';
import type { Gallery } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';

type SortKey = 'created-desc' | 'created-asc' | 'date-desc' | 'date-asc' | 'name-asc';

const SORTS: { key: SortKey; label: string; compare: (a: Gallery, b: Gallery) => number }[] = [
  { key: 'created-desc', label: 'Erstellt: neueste zuerst', compare: (a, b) => b.created_at.localeCompare(a.created_at) },
  { key: 'created-asc', label: 'Erstellt: älteste zuerst', compare: (a, b) => a.created_at.localeCompare(b.created_at) },
  { key: 'date-desc', label: 'Galerie-Datum: neueste zuerst', compare: (a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at) },
  { key: 'date-asc', label: 'Galerie-Datum: älteste zuerst', compare: (a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at) },
  { key: 'name-asc', label: 'Name A–Z', compare: (a, b) => a.name.localeCompare(b.name, 'de') },
];

/**
 * "Reihenfolge bearbeiten" mode of Admin → Galerien: drag & drop (desktop),
 * arrow buttons (touch), and one-click presets like "nach Erstellungsdatum".
 * Every change is saved right away in one request
 * (PUT /admin/galleries/order) and is the same order visitors see in the
 * public galleries overview.
 */
export function AdminGalleryOrder({
  galleries,
  onChange,
  onDone,
}: {
  galleries: Gallery[];
  onChange: (galleries: Gallery[]) => void;
  onDone: () => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (ordered: Gallery[]) => {
    onChange(ordered); // optimistic
    setSaving(true);
    setError('');
    try {
      onChange(await adminGalleriesApi.reorder(ordered.map((g) => g.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    }
    setSaving(false);
  };

  const move = (idx: number, target: number) => {
    if (target < 0 || target >= galleries.length || target === idx) return;
    const next = [...galleries];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    save(next);
  };

  const dropOn = (targetId: string) => {
    const fromId = dragId;
    setDragId(null);
    setDragOverId(null);
    if (!fromId || fromId === targetId) return;
    move(
      galleries.findIndex((g) => g.id === fromId),
      galleries.findIndex((g) => g.id === targetId),
    );
  };

  const applySort = (key: SortKey) => {
    const sort = SORTS.find((s) => s.key === key);
    if (!sort) return;
    save([...galleries].sort(sort.compare));
  };

  return (
    <div className="space-y-4">
      <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4 space-y-3">
        <p className="text-sm text-stone-300">
          Ziehe Galerien am <GripVertical className="inline w-4 h-4 -mt-0.5 text-stone-500" />-Griff an die gewünschte
          Stelle oder nutze die Pfeile. Die Reihenfolge gilt auch für die öffentliche Galerie-Übersicht und wird sofort
          gespeichert.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-stone-500">Automatisch sortieren:</span>
          {SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => applySort(s.key)}
              disabled={saving}
              className="px-3 py-1.5 rounded-md border border-white/10 text-stone-300 hover:bg-white/5 hover:text-white disabled:opacity-50 transition-colors"
            >
              {s.label}
            </button>
          ))}
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>

      <div className="space-y-2">
        {galleries.map((g, idx) => (
          <div
            key={g.id}
            draggable
            onDragStart={(e) => {
              setDragId(g.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              if (dragOverId !== g.id) setDragOverId(g.id);
            }}
            onDrop={(e) => {
              e.preventDefault();
              dropOn(g.id);
            }}
            onDragEnd={() => {
              setDragId(null);
              setDragOverId(null);
            }}
            className={`flex items-center gap-3 bg-white/[0.02] border rounded-lg p-3 transition-colors ${
              dragOverId === g.id && dragId !== g.id ? 'border-stone-300/60 bg-white/[0.06]' : 'border-white/5'
            } ${dragId === g.id ? 'opacity-40' : ''}`}
          >
            <GripVertical className="w-4 h-4 text-stone-500 flex-shrink-0 cursor-grab active:cursor-grabbing" aria-label="Ziehen zum Sortieren" />
            <span className="w-6 text-right text-xs text-stone-500 flex-shrink-0">{idx + 1}</span>
            {g.display_cover_url ? (
              <img src={g.display_cover_url} alt="" draggable={false} className="w-12 h-12 rounded object-cover flex-shrink-0" />
            ) : (
              <div className="w-12 h-12 rounded bg-gradient-to-br from-stone-700 to-stone-900 flex-shrink-0" />
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm text-stone-200 truncate">{g.name}</p>
                {g.protected && <Lock className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
                {g.unlisted && <EyeOff className="w-3.5 h-3.5 text-stone-500 flex-shrink-0" />}
                {!g.published && <span className="text-[10px] text-stone-500 flex-shrink-0">(versteckt)</span>}
              </div>
              <p className="text-xs text-stone-500 truncate">
                {formatDate(g.date)}
                {g.venue ? ` · ${g.venue}` : ''} · erstellt {formatDateTime(g.created_at)}
              </p>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                onClick={() => move(idx, 0)}
                disabled={idx === 0 || saving}
                title="An den Anfang"
                className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
              >
                <ChevronsUp className="w-4 h-4" />
              </button>
              <button
                onClick={() => move(idx, idx - 1)}
                disabled={idx === 0 || saving}
                title="Nach oben"
                className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <button
                onClick={() => move(idx, idx + 1)}
                disabled={idx === galleries.length - 1 || saving}
                title="Nach unten"
                className="w-8 h-8 rounded flex items-center justify-center text-stone-400 hover:bg-white/5 disabled:opacity-30 transition-colors"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <button
        onClick={onDone}
        className="flex items-center gap-2 bg-stone-100 text-stone-900 px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-white transition-colors"
      >
        <Check className="w-4 h-4" /> Fertig
      </button>
    </div>
  );
}
