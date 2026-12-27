import { APP_VERSION, COMING_KEY, SEEN_KEY } from '../lib/updates/news';
import type { DownloadProgress } from '../lib/updates/client';

/*
 * The update in the browser preview. `?preview&update` offers one: a pretend download, then a reload in place of the
 * restart. `?preview&update=arrived` is that reload, `?preview&update=fail` a download that stops halfway.
 */

export type PreviewChannel = { onmessage: (p: DownloadProgress) => void };

const TOTAL = 38_747_385;
const STEPS = 60;
const STEP_MS = 90;
/** The version the preview pretends to come from. */
const BEFORE = '0.5.0';

const mode = () => new URLSearchParams(location.search).get('update');
export const offersUpdate = () => mode() !== null && mode() !== 'arrived';

export async function previewDownload(channel: PreviewChannel): Promise<null> {
  for (let i = 0; i <= STEPS; i++) {
    if (mode() === 'fail' && i > STEPS / 2) throw new Error('The connection was lost.');
    channel.onmessage({ done: Math.round((TOTAL * i) / STEPS), total: TOTAL });
    await new Promise((next) => setTimeout(next, STEP_MS));
  }
  return null;
}

export async function previewRestart(): Promise<never> {
  await new Promise((next) => setTimeout(next, 1200)); // the installer
  location.search = '?preview&update=arrived';
  return new Promise(() => {});
}

/** What's new shows after the pretend update only: every other preview starts on the page it was opened for. */
export function previewNews(): void {
  const arrived = mode() === 'arrived';
  localStorage.setItem(SEEN_KEY, arrived ? BEFORE : APP_VERSION);
  if (arrived) localStorage.setItem(COMING_KEY, APP_VERSION);
  else localStorage.removeItem(COMING_KEY);
}
