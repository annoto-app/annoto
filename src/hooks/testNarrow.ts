import { onTestFinished, vi } from 'vitest';

/** Test helper: a window as narrow as a phone (or not), and a way to change it as a resize does. Ends with the test. */
export function stubNarrow(narrow: boolean): (narrow: boolean) => void {
  const listeners = new Set<() => void>();
  let now = narrow;
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    get matches() { return media.includes('max-width') && now; },
    addEventListener: (_: string, notify: () => void) => listeners.add(notify),
    removeEventListener: (_: string, notify: () => void) => listeners.delete(notify),
  }));
  onTestFinished(() => { vi.unstubAllGlobals(); });
  return (next) => { now = next; listeners.forEach((notify) => notify()); };
}
