import { isTauri } from '@tauri-apps/api/core';

/** Keeps the web app itself in this browser, so it opens without a connection too (sw.js). The desktop app has its
 *  files anyway. */
export function keepForOffline(): void {
  if (!import.meta.env.PROD || isTauri() || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((e: unknown) => console.warn('Annoto will not open offline here', e));
}
