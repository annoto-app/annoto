import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Button } from '../ui/Button';
import { ChangePassphrase } from './ChangePassphrase';
import { ServerRow, SyncConnect } from './SyncConnect';
import { SyncStatusRow } from './SyncSection';
import { SettingRow } from './SettingRow';
import { desktopSetup } from '../../lib/sync/desktopSetup';
import { BACKUP_KEY } from '../../lib/sync/backup';
import { getMeta } from '../../lib/sync/rows';
import type { SqlClient } from '../../lib/db/SqlClient';
import { restartOnSync } from '../../lib/reopen';
import { deleteSyncBackups, disconnectMac, syncConfig, type DesktopSync, type SyncConfigBridge } from '../../lib/sync/desktopSync';
import type { RunningSync } from '../../lib/sync/webBoot';

export interface MacSyncSectionProps {
  desktop: DesktopSync;
  now?: () => number;
  /** Rust's sync.json (tests pass a fake). */
  config?: SyncConfigBridge;
  /** Starts the app over (tests pass a fake). */
  reload?: () => void;
  /** Deletes the copy taken before sync started (tests pass a fake). */
  deleteBackups?: () => Promise<number>;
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
function useBackupPath(db: SqlClient): [string | null, (path: string | null) => void] {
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
  return [path, setPath];
}

/** Settings › Sync on the Mac (plan 3): set sync up, or its status once it runs. */
export function MacSyncSection({ desktop, now, config = syncConfig, reload = restartOnSync, deleteBackups = deleteSyncBackups }: MacSyncSectionProps): ReactElement {
  const setup = useMemo(() => desktopSetup(desktop.deps), [desktop.deps]);
  const { running } = desktop;
  const url = useServerUrl(config);
  const [backup, setBackup] = useBackupPath(desktop.deps.db);
  return (
    <>
      <h2 className="settings__title">Sync</h2>
      {running ? (
        <>
          <p className="settings__text">
            Notes are encrypted before they leave this computer. They sync in the background with your other devices.
          </p>
          <SyncStatusRow scheduler={running.scheduler} now={now} before={url && <ServerRow url={url} tone="idle" />} />
          <h3 className="settings__sub">Vault</h3>
          <ul className="setup-list">
            <ChangePassphrase change={running.changePassphrase} />
          </ul>
          <h3 className="settings__sub">This computer</h3>
          <ul className="setup-list">
            {backup && (
              <BackupCopy
                path={backup}
                remove={async () => {
                  await deleteBackups();
                  await desktop.deps.db.execute('DELETE FROM sync_meta WHERE key = ?', [BACKUP_KEY]);
                  setBackup(null);
                }}
              />
            )}
            <Disconnect running={running} disconnect={() => disconnectMac(running, desktop.deps.keyStore, config, desktop.stopped)} />
          </ul>
        </>
      ) : (
        <SyncConnect config={config} setup={setup} start={desktop.start} restart={reload} />
      )}
    </>
  );
}

/** The copy taken before sync started, and its delete, asked in the page: it still holds what was deleted since. */
function BackupCopy({ path, remove }: { path: string; remove(): Promise<void> }): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await remove();
    } catch (e) {
      setError(`Could not delete the copy: ${e instanceof Error ? e.message : String(e)}.`);
      setBusy(false);
    }
  };

  const about = <>The notes as they were when sync started, at <span className="sync-setup__url">{path}</span></>;
  if (!confirming) {
    return (
      <SettingRow name="Copy from before sync" about={about}>
        <Button variant="secondary" size="sm" aria-label="Delete this copy" onClick={() => setConfirming(true)}>Delete…</Button>
      </SettingRow>
    );
  }
  const question = (
    <div className="setup-row__more" role="group" aria-labelledby="sync-backup-q">
      <p id="sync-backup-q" className="settings__text">
        Delete the copy? It still holds the notes, recordings and images from before sync started, also those
        deleted since. The notes here and on your other devices stay.
      </p>
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <div className="setup-row__actions">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
        <Button variant="danger" size="sm" disabled={busy} onClick={() => void go()}>{busy ? 'Deleting…' : 'Delete'}</Button>
      </div>
    </div>
  );
  return <SettingRow name="Copy from before sync" about={about} extra={question} />;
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

  const about = 'Stops sync and removes the vault keys from this computer. The notes stay here; reconnect with the passphrase to sync again.';
  if (!confirming) {
    return (
      <SettingRow name="Disconnect this computer" about={about}>
        <Button variant="secondary" size="sm" aria-label="Disconnect this computer" onClick={ask}>Disconnect…</Button>
      </SettingRow>
    );
  }
  const question = (
    <div className="setup-row__more" role="group" aria-labelledby="sync-disconnect-q">
      <p id="sync-disconnect-q" className="settings__text">
        Disconnect this computer?{pending !== null && pending > 0 && ` ${changes(pending)} not synced yet stay here and sync after you reconnect.`}
      </p>
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <div className="setup-row__actions">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
        <Button variant="danger" size="sm" disabled={busy} onClick={() => void go()}>{busy ? 'Disconnecting…' : 'Disconnect'}</Button>
      </div>
    </div>
  );
  return <SettingRow name="Disconnect this computer" about={about} extra={question} />;
}
