import { isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

/** A link outside Annoto: the system browser on the desktop, a new tab on the web. */
export function openExternal(url: string): void {
  if (isTauri()) void openUrl(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}
