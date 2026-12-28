import '@testing-library/jest-dom/vitest';
import { afterAll, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// @tiptap/react's useEditor destroys an unmounted editor on a 1ms timeout. On a slow
// runner the file's jsdom was already torn down when it fired, and the editor's
// destroy() threw "window is not defined" (unhandled → the whole run fails). Let
// those timeouts run while the window still exists.
afterAll(async () => {
  cleanup();
  vi.useRealTimers(); // a test may have left fake timers on
  await new Promise((resolve) => setTimeout(resolve, 20));
});

// ProseMirror/TipTap needs these in jsdom for editor mount in tests.
if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () =>
    ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) }) as DOMRect;
}
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
// ProseMirror's posAtCoords asks for elementFromPoint, which jsdom does not have.
if (typeof document !== 'undefined' && !document.elementFromPoint) {
  document.elementFromPoint = () => null;
}
// Ensure localStorage is fully available (Tauri --localstorage-file path warning
// can leave the jsdom storage object without .clear in some environments).
if (typeof window !== 'undefined' && typeof window.localStorage?.clear !== 'function') {
  const store: Record<string, string> = {};
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { store[k] = String(v); },
      removeItem: (k: string) => { delete store[k]; },
      clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
      get length() { return Object.keys(store).length; },
      key: (n: number) => Object.keys(store)[n] ?? null,
    } satisfies Storage,
    writable: true,
  });
}
