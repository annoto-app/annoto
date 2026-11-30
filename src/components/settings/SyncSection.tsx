import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Button } from '../ui/Button';
import { ChangePassphrase } from './ChangePassphrase';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { KeysNotClearedError, lockBrowser, type SyncController } from '../../lib/sync/lock';
import { UPDATE_REQUIRED, VAULT_CHANGED, VAULT_MISSING, type SyncScheduler, type SyncStatus } from '../../lib/sync/scheduler';

/** How often "synced N min ago" is brought up to date. */
const AGO_TICK_MS = 30_000;
const MINUTE = 60_000;

type Tone = 'ok' | 'busy' | 'todo' | 'idle';

function ago(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / MINUTE);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}

const changes = (n: number): string => `${n} ${n === 1 ? 'change' : 'changes'}`;

/** The states in which sync stopped until the page starts again: Sync now cannot help. */
const STOPPED = { 'update-required': UPDATE_REQUIRED, 'vault-changed': VAULT_CHANGED, 'vault-missing': VAULT_MISSING } as const;
const isStopped = (state: SyncStatus['state']): state is keyof typeof STOPPED => Object.hasOwn(STOPPED, state);

/** The status row: a mark, a headline over a quiet line (spec §12: synced, syncing, offline (n pending), error). */
function describe(s: SyncStatus, now: number): { tone: Tone; headline: string; line: string } {
  const waiting = s.pending > 0 ? `${changes(s.pending)} waiting` : null;
  const last = s.lastSyncAt ? `Last synced ${ago(s.lastSyncAt, now)}` : '';
  switch (s.state) {
    case 'syncing':
      return { tone: 'busy', headline: 'Syncing…', line: waiting ?? last };
    case 'offline':
      return { tone: 'idle', headline: 'Offline', line: waiting ?? 'Nothing waiting' };
    case 'error':
      return { tone: 'todo', headline: 'Sync failed', line: s.error ?? '' };
    case 'update-required':
      return {
        tone: 'todo',
        headline: UPDATE_REQUIRED.title,
        line: `${UPDATE_REQUIRED.detail} Sync is paused until this device is updated.`,
      };
    case 'vault-changed':
    case 'vault-missing':
      return { tone: 'todo', headline: STOPPED[s.state].title, line: STOPPED[s.state].detail };
    case 'idle':
      return s.lastSyncAt
        ? { tone: 'ok', headline: `Synced ${ago(s.lastSyncAt, now)}`, line: waiting ?? 'Everything is in sync' }
        : { tone: 'idle', headline: 'Not synced yet', line: waiting ?? '' };
  }
}

/** What a screen reader hears: settled states only, without the time or the count, so a cycle every few seconds
 *  while typing changes nothing in the live region. */
function announcement(s: SyncStatus | null): string {
  switch (s?.state) {
    case 'idle':
      return s.lastSyncAt ? 'Synced' : 'Not synced yet';
    case 'offline':
      return 'Offline';
    case 'error':
      return `Sync failed: ${s.error ?? ''}`;
    case 'update-required':
    case 'vault-changed':
    case 'vault-missing':
      return STOPPED[s.state].title;
    default:
      return '';
  }
}

const settledOrNull = (s: SyncStatus): SyncStatus | null => (s.state === 'syncing' ? null : s);

/** The last status that is not "syncing". */
function useSettledStatus(scheduler: SyncScheduler): SyncStatus | null {
  const [settled, setSettled] = useState(() => settledOrNull(scheduler.status()));
  useEffect(() => {
    const take = (s: SyncStatus) => {
      if (s.state !== 'syncing') setSettled(s);
    };
    const off = scheduler.subscribe(take);
    // Read again once listening: a status that settled after the first render, before the subscription, counts too.
    take(scheduler.status());
    return off;
  }, [scheduler]);
  return settled;
}

/** Ticks so "N min ago" moves on while the section is open. */
function useNow(now: () => number): number {
  const [time, setTime] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setTime(now()), AGO_TICK_MS);
    return () => clearInterval(id);
  }, [now]);
  return time;
}

export interface SyncSectionProps {
  controller: SyncController;
  now?: () => number;
}

/** The status row with Sync now, and its live region (both builds). */
export function SyncStatusRow({ scheduler, now = Date.now, before }: { scheduler: SyncScheduler; now?: () => number; before?: ReactNode }): ReactElement {
  const status = useSyncExternalStore(scheduler.subscribe, scheduler.status);
  const settled = useSettledStatus(scheduler);
  const time = useNow(now);
  const { tone, headline, line } = describe(status, time);
  return (
    <>
      <p className="settings__sr" role="status">{announcement(settled)}</p>
      <ul className="setup-list">
        {before}
        <li className="setup-row">
          <span className={`setup-row__mark setup-row__mark--${tone}`} aria-hidden="true">
            {tone === 'ok' ? <Check /> : tone === 'todo' ? '!' : null}
          </span>
          <div className="setup-row__about">
            <span className="setup-row__name">{headline}</span>
            {line && <span className="setup-row__line">{line}</span>}
          </div>
          <div className="setup-row__end">
            <Button variant="secondary" size="sm" disabled={isStopped(status.state)} onClick={() => void scheduler.syncNow()}>
              Sync now
            </Button>
          </div>
        </li>
      </ul>
    </>
  );
}

/** Settings › Sync on the web (spec §13): the status, Sync now, and Lock this browser. */
export function SyncSection({ controller, now = Date.now }: SyncSectionProps): ReactElement {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <h2 className="settings__title">Sync</h2>
      <p className="settings__text">
        Notes are encrypted before they leave this browser. It keeps its own readable copy and syncs it in the background.
      </p>
      <SyncStatusRow scheduler={controller.scheduler} now={now} />
      <h3 className="settings__sub">Passphrase</h3>
      <ChangePassphrase change={controller.changePassphrase} />
      <h3 className="settings__sub">This browser</h3>
      <p className="settings__text">
        Lock any browser on a computer you don't control. Lock deletes this browser's copy and any changes not synced yet,
        with the vault keys; the vault keeps the rest, and the passphrase opens it here again.
      </p>
      <Button variant="secondary" onClick={() => setConfirming(true)}>Lock this browser</Button>
      {confirming && <LockDialog controller={controller} onCancel={() => setConfirming(false)} />}
    </>
  );
}

/** Counts the changes waiting when it opens (M1): the status's count can be up to a cycle old, or older while sync
 *  is paused. Lock waits for the count, so the warning is never left out. */
function usePendingNow(controller: SyncController): number | null {
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    controller.pending().then(
      (n) => live && setPending(n),
      () => live && setPending(controller.scheduler.status().pending), // the database cannot say: the last count
    );
    return () => {
      live = false;
    };
  }, [controller]);
  return pending;
}

function LockDialog({ controller, onCancel }: { controller: SyncController; onCancel(): void }): ReactElement {
  const card = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = usePendingNow(controller);
  useFocusTrap(card, { onEscape: busy ? undefined : onCancel });

  const lock = async () => {
    setBusy(true);
    setError(null);
    try {
      await lockBrowser(controller);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      setError(
        e instanceof KeysNotClearedError
          ? `Could not lock this browser: ${why}. Sync goes on.`
          : `Could not remove the notes from this browser: ${why}. Reloading finishes the lock.`,
      );
      setBusy(false);
    }
  };

  return (
    <div className="app-overlay sync-lock">
      <div ref={card} className="sync-lock__card" role="alertdialog" aria-modal="true" aria-labelledby="sync-lock-title" aria-describedby="sync-lock-text">
        <h2 id="sync-lock-title" className="sync-lock__title">Lock this browser?</h2>
        <p id="sync-lock-text" className="sync-lock__text">
          The notes and the vault keys leave this browser.
          {pending !== null && pending > 0 && ` ${changes(pending)} not synced yet will be lost.`} To open the notes here again, unlock with the passphrase.
        </p>
        {error && <p className="sync-lock__error" role="alert">{error}</p>}
        <div className="sync-lock__actions">
          <Button variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button variant="danger" disabled={busy || pending === null} onClick={() => void lock()}>{busy ? 'Locking…' : 'Lock'}</Button>
        </div>
      </div>
    </div>
  );
}
