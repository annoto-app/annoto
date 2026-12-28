import { useSyncExternalStore } from 'react';

/**
 * A phone, upright or on its side. There the app has another shape: places at the bottom, pages that open over one
 * another (components/phone, stores/phoneNav). The same words open styles/phone.css: usePhone.test holds them together.
 * The desktop window never gets this small (tauri.conf minWidth), and a tablet keeps the desktop's layout.
 */
export const PHONE = '(max-width: 640px), (max-height: 500px) and (pointer: coarse)';

export const isPhone = (): boolean => globalThis.matchMedia?.(PHONE).matches ?? false; // no window: a store on its own

function subscribe(notify: () => void): () => void {
  const phone = window.matchMedia?.(PHONE);
  phone?.addEventListener('change', notify);
  return () => phone?.removeEventListener('change', notify);
}

export const useIsPhone = (): boolean => useSyncExternalStore(subscribe, isPhone);
