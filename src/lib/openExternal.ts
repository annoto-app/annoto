import { isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

/** On the web these open another app: in a new tab they would leave it empty. */
const IN_PLACE = /^(tel|mailto):/i;

/** A link outside Annoto: the system browser on the desktop, a new tab on the web. */
export function openExternal(url: string): void {
  if (isTauri()) void openUrl(url);
  else if (IN_PLACE.test(url)) window.location.assign(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}
