import { useSyncExternalStore } from 'react';

/** A switch of this device (settings stay per device), read anywhere and followed by the components that `use` it. */
export interface LocalFlag {
  get(): boolean;
  set(on: boolean): void;
  use(): boolean;
}

/** A switch kept in localStorage under `key`; `fallback` until the person sets it, or when storage refuses. */
export function localFlag(key: string, fallback: boolean): LocalFlag {
  const listeners = new Set<() => void>();
  const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  };
  const get = (): boolean => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : v === '1';
    } catch {
      return fallback;
    }
  };
  return {
    get,
    set(on) {
      try {
        localStorage.setItem(key, on ? '1' : '0');
      } catch (e) {
        console.warn('Annoto could not save a setting.', e);
      }
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore(subscribe, get),
  };
}
