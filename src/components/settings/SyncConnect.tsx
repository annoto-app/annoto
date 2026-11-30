import { useEffect, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { Server } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { CreateForm, JoinForm, RecoveryStep, type JoinCopy } from '../sync/UnlockScreen';
import type { DesktopSetup, MacStep } from '../../lib/sync/desktopSetup';
import type { SyncConfigBridge } from '../../lib/sync/desktopSync';
import { isNetworkError } from '../../lib/sync/transport';
import type { PendingVault } from '../../lib/sync/vault';

const JOIN_COPY: JoinCopy = { title: 'Join the vault', line: "Enter the vault passphrase. The vault's notes come to this computer.", submit: 'Join', busy: 'Joining…' };
const RECONNECT_COPY: JoinCopy = { title: 'Reconnect this computer', line: 'Enter the vault passphrase to sync this computer again.', submit: 'Reconnect', busy: 'Reconnecting…' };
const RESUME_COPY: JoinCopy = { title: 'Finish joining the vault', line: "The first sync was cut short. Enter the vault passphrase to receive the rest of the vault's notes.", submit: 'Reconnect', busy: 'Receiving notes…' };
const CREATE_NOTE = 'Every note on this computer goes into the vault, encrypted. Annoto saves a copy of them beside annoto.db first.';
const UNREACHABLE = "Can't reach the server. Check the address and the connection.";
/** How long "This Mac joined the vault" stays before the app starts over to open the vault's notes. */
export const JOINED_NOTICE_MS = 1200;

type Phase =
  | { kind: 'loading' }
  | { kind: 'connect' }
  | { kind: 'unreachable'; url: string }
  | { kind: MacStep; url: string }
  | { kind: 'recovery'; url: string; pending: PendingVault; recoveryKey: string }
  | { kind: 'starting'; url: string }
  | { kind: 'joined'; url: string }
  | { kind: 'not-started'; url: string; reason: string };

/** Rust's text for a failed connect: unreachable, or a person-facing reason (a bad address). */
function connectErrorText(e: unknown): string {
  const text = typeof e === 'string' ? e : e instanceof Error ? e.message : String(e);
  return /^(network|timeout)/.test(text) ? UNREACHABLE : text;
}

/** What the saved server allows this Mac to do. */
async function readPhase(config: SyncConfigBridge, setup: DesktopSetup): Promise<Phase> {
  const saved = await config.get().catch(() => null);
  if (!saved) return { kind: 'connect' };
  try {
    return { kind: await setup.step(), url: saved.url };
  } catch {
    return { kind: 'unreachable', url: saved.url };
  }
}

export interface SyncConnectProps {
  config: SyncConfigBridge;
  setup: DesktopSetup;
  /** Starts sync in place once the vault is created or this Mac reconnected (DesktopSync.start). */
  start(): Promise<boolean>;
  /** Starts the app over: after a join, whose pull replaced every table the open app read. */
  restart(): void;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Settings › Sync on a Mac that does not sync yet: connect to a server, then create, join or reconnect. */
export function SyncConnect({ config, setup, start, restart }: SyncConnectProps): ReactElement {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void readPhase(config, setup).then((next) => {
      if (live) setPhase(next);
    });
    return () => {
      live = false;
    };
  }, [config, setup, attempt]);
  const again = () => {
    setPhase({ kind: 'loading' });
    setAttempt((n) => n + 1);
  };

  const forget = async () => {
    await config.clear().catch(() => {});
    setPhase({ kind: 'connect' });
  };

  /** Create and reconnect: the database the app reads is the same, so sync starts without a restart. */
  const startHere = (url: string) => {
    setPhase({ kind: 'starting', url });
    start().then(
      (started) => !started && setPhase({ kind: 'not-started', url, reason: 'the vault keys were not found' }),
      (e: unknown) => setPhase({ kind: 'not-started', url, reason: errorText(e) }),
    );
  };
  const joined = (url: string) => {
    setPhase({ kind: 'joined', url });
    setTimeout(restart, JOINED_NOTICE_MS);
  };

  if (phase.kind === 'loading') return <p className="settings__text" role="status">Checking the server…</p>;
  if (phase.kind === 'connect') return <ConnectForm config={config} onConnected={again} />;

  return (
    <div className="sync-setup">
      <ul className="setup-list">
        <ServerRow url={phase.url} tone={phase.kind === 'unreachable' ? 'todo' : 'ok'}>
          {phase.kind !== 'starting' && phase.kind !== 'joined' && phase.kind !== 'refused' && (
            <Button variant="ghost" size="sm" onClick={() => void forget()}>Use another server</Button>
          )}
        </ServerRow>
      </ul>
      {phase.kind === 'unreachable' && (
        <>
          <p className="unlock__error" role="alert">{UNREACHABLE}</p>
          <Button variant="secondary" onClick={again}>Try again</Button>
        </>
      )}
      {phase.kind === 'create' && (
        <CreateForm level={3} note={CREATE_NOTE} actions={setup}
          onPrepared={(pending, recoveryKey) => setPhase({ kind: 'recovery', url: phase.url, pending, recoveryKey })} />
      )}
      {phase.kind === 'recovery' && (
        <RecoveryStep level={3} actions={setup} pending={phase.pending} recoveryKey={phase.recoveryKey}
          onCreated={() => startHere(phase.url)} onVaultExists={again} />
      )}
      {phase.kind === 'join' && <JoinForm level={3} copy={JOIN_COPY} actions={setup} onJoined={() => joined(phase.url)} />}
      {phase.kind === 'reconnect' && (
        <JoinForm level={3} copy={RECONNECT_COPY} actions={{ join: setup.reconnect }} onJoined={() => startHere(phase.url)} />
      )}
      {phase.kind === 'resume' && (
        <JoinForm level={3} copy={RESUME_COPY} actions={{ join: setup.reconnect }} onJoined={() => joined(phase.url)} />
      )}
      {phase.kind === 'starting' && <p className="settings__text" role="status">Starting sync…</p>}
      {phase.kind === 'joined' && (
        <div className="unlock__form" role="status">
          <h3 className="unlock__title">This computer joined the vault</h3>
          <p className="unlock__line">Annoto restarts to open the vault's notes…</p>
        </div>
      )}
      {phase.kind === 'not-started' && (
        <>
          <p className="unlock__error" role="alert">Sync did not start: {phase.reason}. Restart Annoto to try again.</p>
          <Button variant="secondary" onClick={restart}>Restart Annoto</Button>
        </>
      )}
      {phase.kind === 'refused' && (
        <>
          <h3 className="unlock__title">This computer already has notes</h3>
          <p className="settings__text">
            This server holds a vault this computer never joined, and joining would mix two sets of notes. To sync the notes
            here, connect to a server with no vault yet, or erase this server's vault and create a new one from this
            computer.
          </p>
          <EraseServerVault erase={setup.eraseServerVault} onErased={again}
            alongside={<Button variant="secondary" onClick={() => void forget()}>Use another server</Button>} />
        </>
      )}
    </div>
  );
}

/** The server this Mac talks to, as a Settings row: in the same place while setting up and once sync runs. */
export function ServerRow({ url, tone, children }: { url: string; tone: 'ok' | 'todo' | 'idle'; children?: ReactNode }): ReactElement {
  return (
    <li className="setup-row">
      <span className={`setup-row__mark setup-row__mark--${tone}`} aria-hidden="true">
        {tone === 'todo' ? '!' : <Server size={13} />}
      </span>
      <div className="setup-row__about">
        <span className="setup-row__name">Server</span>
        <span className="setup-row__line sync-setup__url">{url}</span>
      </div>
      {children && <div className="setup-row__end">{children}</div>}
    </li>
  );
}

const ERASE_WORD = 'erase';

interface EraseServerVaultProps {
  erase(): Promise<void>;
  onErased(): void;
  /** The other way on, beside the Erase button until the confirmation opens. */
  alongside?: ReactNode;
}

/** Asked in the page, as Disconnect is: what is lost, then the word typed, so a stray click erases nothing. */
function EraseServerVault({ erase, onErased, alongside }: EraseServerVaultProps): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const cancel = () => {
    setConfirming(false);
    setTyped('');
    setError('');
  };
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await erase();
      onErased();
    } catch (e) {
      setError(`Could not erase the vault: ${errorText(e)}`);
      setBusy(false);
    }
  };

  if (!confirming) {
    return (
      <div className="sync-setup__actions sync-setup__actions--start">
        {alongside}
        <Button variant="secondary" onClick={() => setConfirming(true)}>Erase the server's vault…</Button>
      </div>
    );
  }
  return (
    <div className="sync-setup" role="group" aria-labelledby="sync-erase-q">
      <p id="sync-erase-q" className="settings__text">
        Erasing removes every note in the server's vault for good. Other devices that synced with it stop syncing and
        keep their own copy, but notes only on them don't reach the new vault.
      </p>
      <Input label={`Type ${ERASE_WORD} to confirm`} autoComplete="off" spellCheck={false} value={typed}
        onChange={(e) => setTyped(e.target.value)} disabled={busy} />
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <div className="sync-setup__actions sync-setup__actions--start">
        <Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
        <Button variant="danger" disabled={busy || typed.trim().toLowerCase() !== ERASE_WORD} onClick={() => void go()}>
          {busy ? 'Erasing…' : 'Erase vault'}
        </Button>
      </div>
    </div>
  );
}

function ConnectForm({ config, onConnected }: { config: SyncConfigBridge; onConnected(): void }): ReactElement {
  const [url, setUrl] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current || !url || !password) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const answer = await config.connect(url, password);
      if (answer.status === 200) {
        setPassword('');
        onConnected();
        return;
      }
      setError(answer.status === 401 ? 'Wrong server password.' : `The server answered ${answer.status}. Is this an Annoto server?`);
    } catch (err) {
      setError(isNetworkError(err) ? UNREACHABLE : connectErrorText(err));
    }
    inFlight.current = false;
    setBusy(false);
  };

  return (
    <form className="sync-setup unlock__form" onSubmit={(e) => void submit(e)}>
      <p className="settings__text">
        Sync this computer with your Annoto server. Notes are encrypted here before they leave.
      </p>
      <Input label="Server address" type="url" placeholder="https://annoto.your-tailnet.ts.net" autoComplete="url"
        spellCheck={false} hint="The https address your Annoto server answers on." value={url}
        onChange={(e) => setUrl(e.target.value)} disabled={busy} />
      <Input label="Server password" type="password" autoComplete="current-password" hint="The ANNOTO_PASSWORD the server runs with. The vault passphrase comes next."
        value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy || !url || !password}>{busy ? 'Connecting…' : 'Connect'}</Button>
    </form>
  );
}
