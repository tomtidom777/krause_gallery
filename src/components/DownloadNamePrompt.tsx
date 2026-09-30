import { useRef, useState } from 'react';

// Shared by every download trigger (gallery bulk/selection ZIP, the
// lightbox's single-photo download, the favorites bulk download) --
// `requestName()` opens a small modal asking the downloader to optionally
// type their name, and resolves with that name (or null if they skip it,
// either via the explicit "Ohne Namen fortfahren" link or by clicking
// outside/closing). Callers await it before starting the actual download.
// Purely a courtesy to the gallery owner (so the activity feed can show who
// downloaded something instead of just "jemand") -- never required, and
// never shown to the admin themselves (callers gate that via their own
// `isAdmin` check before calling `requestName`).
export function useDownloadNamePrompt() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const resolverRef = useRef<((name: string | null) => void) | null>(null);

  const requestName = () =>
    new Promise<string | null>((resolve) => {
      setValue('');
      resolverRef.current = resolve;
      setOpen(true);
    });

  const finish = (name: string | null) => {
    setOpen(false);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(name);
  };

  const prompt = open ? (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        // Stop here: this prompt can be mounted inside another modal that
        // closes itself on an outside click (e.g. FavoritesView) -- a click
        // meant to just skip the name shouldn't bubble up and close that
        // outer modal too.
        e.stopPropagation();
        finish(null);
      }}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          finish(value.trim() || null);
        }}
        className="bg-[#111] border border-white/10 rounded-2xl max-w-sm w-full p-6 space-y-4"
      >
        <div>
          <h3 className="text-lg font-light">Wie heißt du?</h3>
          <p className="text-xs text-stone-500 mt-1">
            Optional — hilft dem Galerie-Betreiber zu sehen, wer welche Fotos herunterlädt.
          </p>
        </div>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Dein Name"
          maxLength={80}
          className="w-full bg-transparent border border-white/15 rounded-lg px-4 py-2.5 text-sm focus:border-amber-400/50 focus:outline-none"
        />
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => finish(null)}
            className="text-xs text-stone-500 hover:text-stone-300 underline underline-offset-2"
          >
            Ohne Namen fortfahren
          </button>
          <button
            type="submit"
            className="bg-stone-100 text-stone-900 rounded-lg px-4 py-2 text-sm font-medium hover:bg-white transition-colors whitespace-nowrap"
          >
            Herunterladen
          </button>
        </div>
      </form>
    </div>
  ) : null;

  return { requestName, prompt };
}
