import { useEffect } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useMeaningSelector, useMeaningStoreApi } from '../../stores/MeaningContext';

/** How often it looks whether there are notes to read. */
const TICK_MS = 5_000;
/** Without a key or a click in Annoto for this long, the person isn't writing. */
const IDLE_MS = 4_000;

/**
 * Keeps the index of search by meaning (docs/search-by-meaning.md) up to date: once the model is there, it reads the
 * notes that are new or changed, whenever nobody is typing. A key or a click pauses it before its next few pieces.
 * Renders nothing.
 */
export function MeaningIndexer(): null {
  const ws = useWorkspaceStoreApi();
  const meaning = useMeaningStoreApi();
  const on = useMeaningSelector((s) => s.model?.state === 'ready');

  useEffect(() => {
    if (!on) return;
    let lastInput = Date.now();
    const touched = () => { lastInput = Date.now(); };
    const idle = () => Date.now() - lastInput >= IDLE_MS;
    window.addEventListener('keydown', touched, true);
    window.addEventListener('pointerdown', touched, true);
    // Any change in the workspace may be a changed note; without one there is nothing to look for.
    let changed = true;
    const off = ws.subscribe(() => { changed = true; });
    const tick = async () => {
      if (!idle() || (!changed && meaning.getState().waiting === 0)) return;
      changed = false;
      await meaning.getState().pass(idle);
    };
    const timer = setInterval(() => void tick().catch((e: unknown) => console.warn('[annoto] reading notes for search by meaning failed:', e)), TICK_MS);
    return () => {
      clearInterval(timer);
      off();
      window.removeEventListener('keydown', touched, true);
      window.removeEventListener('pointerdown', touched, true);
    };
  }, [on, ws, meaning]);

  return null;
}
