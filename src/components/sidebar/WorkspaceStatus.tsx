import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useOnline } from '../../hooks/useOnline';
import type { SyncStatus } from '../../lib/sync/scheduler';
import { syncLine, workspaceLine } from '../../lib/sync/statusText';
import type { RunningSync } from '../../lib/sync/webBoot';
import { useListenSelector } from '../../stores/ListenContext';
import { useRunningSync } from '../../stores/syncController';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { AppLogo } from '../ui/AppLogo';
import { Popover } from '../ui/Popover';
import { SyncDetails } from './SyncDetails';

/** A cycle shorter than this keeps showing "Synced": saving while typing must not flash the line. */
export const SLOW_SYNC_MS = 1500;
/** How often "Synced · 2 min ago" is brought up to date, only while it shows. */
const AGO_TICK_MS = 30_000;

const listenToNothing = () => () => {};
const noStatus = () => null;

/** The status to show; null when sync is off. A cycle shows at once after trouble or a pause, and after "Synced" only
 *  once it is slow. */
function useShownStatus(running: RunningSync | null): SyncStatus | null {
  const status = useSyncExternalStore(running?.scheduler.subscribe ?? listenToNothing, running?.scheduler.status ?? noStatus);
  const [settled, setSettled] = useState(status);
  const [slow, setSlow] = useState(false);
  const syncing = status?.state === 'syncing';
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
  const synced = settled?.state === 'idle' && settled.lastSyncAt !== null;
  return syncing && (slow || !synced) ? status : settled;
}

function useClock(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), AGO_TICK_MS);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** What runs now and shows nowhere else once its page is left. A recording has its own row, right below. */
function useRunningWork(): string | null {
  const importing = useWorkspaceSelector((s) => s.importing);
  const summarizing = useListenSelector((s) => s.summarizing !== null);
  if (importing) return 'Importing notes…';
  return summarizing ? 'Summarizing a meeting…' : null;
}

/** The logo, the name and one true line about the workspace (statusText.ts has the rules); a click opens the details. */
export function WorkspaceStatus({ onSettings }: { onSettings(): void }): ReactElement {
  const running = useRunningSync();
  const status = useShownStatus(running);
  const work = useRunningWork();
  const online = useOnline();
  const now = useClock(status?.state === 'idle' && status.lastSyncAt !== null);
  const sync = status && syncLine(status, now, online);
  const line = workspaceLine(sync, work);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  return (
    <div className="app-ws__status">
      <button
        ref={button}
        type="button"
        className="app-ws__button"
        aria-label={`Annoto, ${[line.label, line.more].filter(Boolean).join(' · ')}`}
        aria-description={line.hint}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tooltip={open ? undefined : line.hint}
        onClick={() => setOpen((o) => !o)}
      >
        <AppLogo className="app-ws__logo" />
        <span className="app-ws__meta">
          <span className="app-ws__name">Annoto</span>
          <span className="app-ws__sub">
            <span className="app-ws__label">
              {sync || work ? <span className={`sync-dot sync-dot--${line.tone}`} aria-hidden="true" /> : null}
              <span>{line.label}</span>
            </span>
            {line.more ? <span className="app-ws__more">· {line.more}</span> : null}
          </span>
        </span>
      </button>
      {open && (
        <Popover label="Sync" onClose={(refocus) => { setOpen(false); if (refocus) button.current?.focus(); }}>
          <SyncDetails running={running} status={status} sync={sync} work={work} onSettings={() => { setOpen(false); onSettings(); }} />
        </Popover>
      )}
    </div>
  );
}
