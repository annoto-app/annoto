import type { ReactNode } from 'react';
import type { SyncController } from '../lib/sync/lock';
import type { LiveDesktopSync } from '../lib/sync/desktopSync';
import { DesktopSyncContext, SyncControllerContext } from './syncController';

interface SyncProviderProps {
  /** The web build's sync. */
  controller: SyncController | null;
  /** The Mac's sync. */
  desktop?: LiveDesktopSync | null;
  children: ReactNode;
}

/** Provides sync to Settings › Sync (read with useSyncController / useDesktopSync, syncController.ts). */
export function SyncProvider({ controller, desktop = null, children }: SyncProviderProps) {
  return (
    <SyncControllerContext.Provider value={controller}>
      <DesktopSyncContext.Provider value={desktop}>{children}</DesktopSyncContext.Provider>
    </SyncControllerContext.Provider>
  );
}
