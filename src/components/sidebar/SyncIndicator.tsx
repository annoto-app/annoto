import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useRunningSync } from '../../stores/syncController';
import type { SyncScheduler, SyncStatus } from '../../lib/sync/scheduler';

/** A cycle shorter than this keeps showing the last settled state: saving while typing must not flash the line. */
export const SLOW_SYNC_MS = 1500;

type Tone = 'ok' | 'busy' | 'idle' | 'todo';

/** The quiet line for a settled status (spec §12: synced, syncing, offline (n pending), error). */
export function footLabel(s: SyncStatus): { label: string; tone: Tone } {
  switch (s.state) {
    case 'syncing':
      return { label: 'Syncing…', tone: 'busy' };
    case 'offline':
      return { label: s.pending > 0 ? `Offline · ${s.pending} waiting` : 'Offline', tone: 'idle' };
    case 'error':
      return { label: 'Sync failed', tone: 'todo' };
    case 'update-required':
    case 'vault-changed':
    case 'vault-missing':
      return { label: 'Sync stopped', tone: 'todo' };
    case 'idle':
      return s.lastSyncAt ? { label: 'Synced', tone: 'ok' } : { label: 'Not synced yet', tone: 'idle' };
  }
}

/** The status to show: the last settled one, or "syncing" once a cycle has run for SLOW_SYNC_MS. */
function useShownStatus(scheduler: SyncScheduler): SyncStatus {
  const status = useSyncExternalStore(scheduler.subscribe, scheduler.status);
  const [settled, setSettled] = useState(status);
  const [slow, setSlow] = useState(false);
  const syncing = status.state === 'syncing';
  if (!syncing && settled !== status) {
    // Adjusting state while rendering (React's pattern for derived state): a settled status replaces the last one.
    setSettled(status);
    setSlow(false);
  }
  useEffect(() => {
    if (!syncing) return;
    const t = setTimeout(() => setSlow(true), SLOW_SYNC_MS);
    return () => clearTimeout(t);
  }, [syncing]);
  return syncing && slow ? status : settled;
}

export function SyncLine({ scheduler, onOpen }: { scheduler: SyncScheduler; onOpen(): void }): ReactElement {
  const { label, tone } = footLabel(useShownStatus(scheduler));
  return (
    <button type="button" className={`sync-foot sync-foot--${tone}`} onClick={onOpen} aria-label={`${label}. Open sync settings`}>
      <span className="sync-foot__dot" aria-hidden="true" />
      {label}
    </button>
  );
}

/** The sidebar footer's sync line; nothing when sync is off. */
export function SyncIndicator({ onOpen }: { onOpen(): void }): ReactElement | null {
  const running = useRunningSync();
  return running ? <SyncLine scheduler={running.scheduler} onOpen={onOpen} /> : null;
}
