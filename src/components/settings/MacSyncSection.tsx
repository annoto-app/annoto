import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Button } from '../ui/Button';
import { ChangePassphrase } from './ChangePassphrase';
import { ServerRow, SyncConnect } from './SyncConnect';
import { SyncStatusRow } from './SyncSection';
import { desktopSetup } from '../../lib/sync/desktopSetup';
import { BACKUP_KEY } from '../../lib/sync/backup';
import { getMeta } from '../../lib/sync/rows';
import type { SqlClient } from '../../lib/db/SqlClient';
import { restartOnSync } from '../../lib/reopen';
import { disconnectMac, syncConfig, type DesktopSync, type SyncConfigBridge } from '../../lib/sync/desktopSync';
import type { RunningSync } from '../../lib/sync/webBoot';

export interface MacSyncSectionProps {
  desktop: DesktopSync;
  now?: () => number;
  /** Rust's sync.json (tests pass a fake). */
  config?: SyncConfigBridge;
  /** Starts the app over (tests pass a fake). */
  reload?: () => void;
}

/** The server address Rust keeps; null until read, or when it cannot be (the row is left out). */
function useServerUrl(config: SyncConfigBridge): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    config.get().then(
      (saved) => live && setUrl(saved?.url ?? null),
      () => live && setUrl(null),
    );
    return () => {
      live = false;
    };
  }, [config]);
  return url;
}

/** Where the copy taken before sync started went (backup.ts); null when there is none or it cannot be read. */
function useBackupPath(db: SqlClient): string | null {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    getMeta(db, BACKUP_KEY).then(
      (p) => live && setPath(p),
      () => live && setPath(null),
    );
    return () => {
      live = false;
    };
  }, [db]);
  return path;
}

/** Settings › Sync on the Mac (plan 3): set sync up, or its status once it runs. */
export function MacSyncSection({ desktop, now, config = syncConfig, reload = restartOnSync }: MacSyncSectionProps): ReactElement {
  const setup = useMemo(() => desktopSetup(desktop.deps), [desktop.deps]);
  const { running } = desktop;
  const url = useServerUrl(config);
  const backup = useBackupPath(desktop.deps.db);
  return (
    <>
      <h2 className="settings__title">Sync</h2>
      {running ? (
        <>
          <p className="settings__text">
            Notes are encrypted before they leave this computer. They sync in the background with your other devices.
          </p>
          <SyncStatusRow scheduler={running.scheduler} now={now} before={url && <ServerRow url={url} tone="idle" />} />
          <h3 className="settings__sub">Passphrase</h3>
          <ChangePassphrase change={running.changePassphrase} />
          <h3 className="settings__sub">This computer</h3>
          <p className="settings__text">
            Disconnecting stops sync and removes the vault keys from this computer. The notes stay here; reconnect with the
            passphrase to sync again.
          </p>
          {backup && (
            <p className="settings__text">
              A copy of the notes from before sync started is kept at <span className="sync-setup__url">{backup}</span>
            </p>
          )}
          <Disconnect running={running} disconnect={() => disconnectMac(running, desktop.deps.keyStore, config, desktop.stopped)} />
        </>
      ) : (
        <SyncConnect config={config} setup={setup} start={desktop.start} restart={reload} />
      )}
    </>
  );
}

const changes = (n: number): string => `${n} ${n === 1 ? 'change' : 'changes'}`;

/** Asked in the page, not in a dialog: what stays, and the changes not synced yet. */
function Disconnect({ running, disconnect }: { running: RunningSync; disconnect(): Promise<void> }): ReactElement {
  const [pending, setPending] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const asked = useRef(0);

  const ask = () => {
    const mine = ++asked.current;
    setConfirming(true);
    setPending(null);
    running.pending().then(
      (n) => mine === asked.current && setPending(n),
      () => mine === asked.current && setPending(running.scheduler.status().pending),
    );
  };

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await disconnect();
    } catch (e) {
      setError(`Could not disconnect: ${e instanceof Error ? e.message : String(e)}. Sync goes on.`);
      setBusy(false);
    }
  };

  if (!confirming) return <div><Button variant="secondary" onClick={ask}>Disconnect this computer</Button></div>;
  return (
    <div className="sync-setup" role="group" aria-labelledby="sync-disconnect-q">
      <p id="sync-disconnect-q" className="settings__text">
        Disconnect this computer?{pending !== null && pending > 0 && ` ${changes(pending)} not synced yet stay here and sync after you reconnect.`}
      </p>
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <div className="sync-setup__actions sync-setup__actions--start">
        <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
        <Button variant="danger" disabled={busy} onClick={() => void go()}>{busy ? 'Disconnecting…' : 'Disconnect'}</Button>
      </div>
    </div>
  );
}
