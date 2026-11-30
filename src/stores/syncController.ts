import { createContext, useContext, useSyncExternalStore } from 'react';
import type { SyncController } from '../lib/sync/lock';
import type { DesktopSync, LiveDesktopSync } from '../lib/sync/desktopSync';
import type { RunningSync } from '../lib/sync/webBoot';

/** The web build's sync (Settings › Sync). SyncProvider (SyncContext.tsx) sets it. */
export const SyncControllerContext = createContext<SyncController | null>(null);
/** The Mac's sync, set up or not. null on the web. */
export const DesktopSyncContext = createContext<LiveDesktopSync | null>(null);

const listenToNothing = () => () => {};
const noDesktop = () => null;

/** The web build's sync; null on the Mac. */
export function useSyncController(): SyncController | null {
  return useContext(SyncControllerContext);
}

/** The web build (a browser on the sync server): the desktop app's local parts — the AI's MCP server, calendars,
 *  meeting recording, the launcher — are not there. */
export function useIsWebBuild(): boolean {
  return useSyncController() !== null;
}

/** The Mac's sync, as it is now (it starts and stops without a restart); null on the web. */
export function useDesktopSync(): DesktopSync | null {
  const live = useContext(DesktopSyncContext);
  return useSyncExternalStore(live?.subscribe ?? listenToNothing, live?.get ?? noDesktop);
}

/** Sync running in the background on either build; null when it is off. */
export function useRunningSync(): RunningSync | null {
  const web = useSyncController();
  const desktop = useDesktopSync();
  return web ?? desktop?.running ?? null;
}
