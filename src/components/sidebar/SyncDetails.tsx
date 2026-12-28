import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { whenLabel } from '../../lib/history/versionTime';
import { syncConfig } from '../../lib/sync/desktopSync';
import type { SyncStatus } from '../../lib/sync/scheduler';
import { changes, reasonText, type StatusLine } from '../../lib/sync/statusText';
import type { RunningSync } from '../../lib/sync/webBoot';
import { useIsWebBuild } from '../../stores/syncController';
import { useServerUrl } from '../sync/useServerUrl';
import { Button } from '../ui/Button';

interface Props {
  /** null: sync is off. */
  running: RunningSync | null;
  status: SyncStatus | null;
  sync: StatusLine | null;
  work: string | null;
  onSettings(): void;
}

/** Sync waits for the person elsewhere: neither Sync now nor a pause would do anything. */
const STOPPED: readonly SyncStatus['state'][] = ['update-required', 'vault-changed', 'vault-missing', 'vault-behind'];

function Row({ name, children }: { name: string; children: ReactNode }): ReactElement {
  return <div className="sync-pop__row"><dt>{name}</dt><dd>{children}</dd></div>;
}

function Server(): ReactElement | null {
  const web = useIsWebBuild();
  return web ? <Row name="Server">{location.host}</Row> : <SavedServer />;
}

function SavedServer(): ReactElement | null {
  const url = useServerUrl(syncConfig);
  return url ? <Row name="Server">{url.replace(/^https?:\/\//, '')}</Row> : null;
}

function Rows({ running, status, problem }: { running: RunningSync; status: SyncStatus; problem: string | null }): ReactElement {
  const web = useIsWebBuild();
  return (
    <>
      <Server />
      {/* The letters other devices call it by, on a version they keep from here (ConflictBanner). */}
      <Row name="This device">{web ? 'This browser' : 'This computer'} ({running.deviceId.slice(0, 6)})</Row>
      <Row name="Last sync">{status.lastSyncAt ? whenLabel(status.lastSyncAt) : 'Not since Annoto opened'}</Row>
      <Row name="Waiting">{status.pending > 0 ? changes(status.pending) : 'Nothing'}</Row>
      {problem ? <Row name="Last error">{problem}</Row> : null}
    </>
  );
}

function Actions({ running, status, onSettings }: { running: RunningSync; status: SyncStatus; onSettings(): void }): ReactElement {
  const { scheduler } = running;
  const paused = status.state === 'paused';
  if (STOPPED.includes(status.state)) {
    return <div className="sync-pop__actions"><Button variant="secondary" size="sm" onClick={onSettings}>Sync settings</Button></div>;
  }
  return (
    <div className="sync-pop__actions">
      {!paused ? <Button variant="secondary" size="sm" onClick={() => void scheduler.syncNow()}>Sync now</Button> : null}
      <Button variant={paused ? 'secondary' : 'ghost'} size="sm" onClick={() => (paused ? scheduler.start() : void scheduler.pause())}>
        {paused ? 'Resume' : 'Pause'}
      </Button>
      <Button variant="ghost" size="sm" className="sync-pop__settings" onClick={onSettings}>Sync settings</Button>
    </div>
  );
}

/** What is behind the line under the logo: the server, this device, the last sync, what waits, what went wrong. */
export function SyncDetails({ running, status, sync, work, onSettings }: Props): ReactElement {
  const top = useRef<HTMLDivElement>(null);
  // The focus starts on the panel, not on a button: a screen reader reads it, Tab goes to the actions, Esc closes.
  useEffect(() => top.current?.focus({ preventScroll: true }), []);
  const now = work ? <Row name="Now">{work}</Row> : null;

  if (!running || !status || !sync) {
    return (
      <div ref={top} tabIndex={-1} className="sync-pop">
        <p className="sync-pop__title">On this computer</p>
        <p className="sync-pop__hint">Your notes are only here. Sync keeps them the same on your other devices, through a server you run.</p>
        {now ? <dl className="sync-pop__rows">{now}</dl> : null}
        <div className="sync-pop__actions"><Button variant="secondary" size="sm" onClick={onSettings}>Set up sync</Button></div>
      </div>
    );
  }

  // A failure's reason is the panel's first line; while the next try runs, it moves to a row of its own.
  const problem = status.state === 'syncing' && status.error ? reasonText(status.error) : null;
  return (
    <div ref={top} tabIndex={-1} className="sync-pop">
      <p className="sync-pop__title">
        <span className={`sync-dot sync-dot--${sync.tone}`} aria-hidden="true" />
        <span role="status">{sync.label}</span>
        {sync.more && !sync.hint ? <span className="sync-pop__more">{sync.more}</span> : null}
      </p>
      {sync.hint ? <p className="sync-pop__hint">{sync.hint}</p> : null}
      <dl className="sync-pop__rows">
        {now}
        <Rows running={running} status={status} problem={problem} />
      </dl>
      <Actions running={running} status={status} onSettings={onSettings} />
    </div>
  );
}
