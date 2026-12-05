import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type HTMLAttributes, type ReactElement, type Ref } from 'react';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Input } from '../ui/Input';
import { DamagedKeyringError, MIN_PASSPHRASE, passphraseLength, samePassphrase, WrongSecretError } from '../../lib/sync/crypto';
import type { StoredVault } from '../../lib/sync/keyStore';
import type { UnlockActions } from '../../lib/sync/vaultActions';
import { VaultExistsError, type PendingVault } from '../../lib/sync/vault';
import { MacHasNotesError } from '../../lib/sync/desktopSetup';
import { BackupError } from '../../lib/sync/backup';
import './unlock.css';

export type { UnlockActions };

export interface UnlockScreenProps {
  actions: UnlockActions;
  onJoined(v: StoredVault): void;
  onCreated(v: StoredVault, recoveryKey: string): void;
}

type Phase =
  | { kind: 'checking' }
  | { kind: 'join'; notice?: string }
  | { kind: 'start' }
  | { kind: 'elsewhere' }
  | { kind: 'create' }
  | { kind: 'recovery'; pending: PendingVault; recoveryKey: string }
  | { kind: 'error' };

const VAULT_EXISTS = 'A vault already exists on this server. Unlock it with its passphrase.';
const CREATE_WARNING = "A device that already has notes can't join this vault later.";
/** Spec §6: the keyring on the server is what an offline guess works against. */
const GUESS_WARNING = "A weak passphrase can be guessed offline by anyone who gets the server's files.";

/** The forms' heading: h1 on the full-screen card, h3 inside Settings › Sync on the Mac. */
type Level = 1 | 3;

function Title({ level, children, ...rest }: { level: Level; children: string; ref?: Ref<HTMLHeadingElement> } & HTMLAttributes<HTMLHeadingElement>): ReactElement {
  const Tag = level === 1 ? 'h1' : 'h3';
  return <Tag id="unlock-title" className="unlock__title" {...rest}>{children}</Tag>;
}

/** What the passphrase form says: unlocking a browser, or joining / reconnecting a Mac. */
export interface JoinCopy {
  title: string;
  line: string;
  submit: string;
  busy: string;
}

const UNLOCK_COPY: JoinCopy = { title: 'Unlock your notes', line: 'Enter the vault passphrase to open this browser.', submit: 'Unlock', busy: 'Unlocking…' };

function joinErrorText(e: unknown): string {
  if (e instanceof WrongSecretError) return 'Wrong passphrase. Try again.';
  if (e instanceof MacHasNotesError) return 'This computer has notes now, so it can only create a vault.';
  if (e instanceof BackupError) return e.message;
  if (e instanceof DamagedKeyringError) return 'The vault on the server looks damaged.';
  return 'Could not reach the server. Check the connection and try again.';
}

export function UnlockScreen({ actions, onJoined, onCreated }: UnlockScreenProps): ReactElement {
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    actions.getVault().then(
      (keyring) => { if (live) setPhase({ kind: keyring ? 'join' : 'start' }); },
      () => { if (live) setPhase({ kind: 'error' }); },
    );
    return () => { live = false; };
  }, [actions, attempt]);

  return (
    <main className="unlock" aria-labelledby="unlock-title">
      <div className="unlock__card">
        {phase.kind === 'checking' && (
          <>
            <h1 id="unlock-title" className="unlock__title">Annoto</h1>
            <p className="unlock__line" role="status">Checking the vault…</p>
          </>
        )}
        {phase.kind === 'error' && (
          <>
            <h1 id="unlock-title" className="unlock__title">Can't reach the server</h1>
            <p className="unlock__line">Check the connection, then try again.</p>
            <Button onClick={() => { setPhase({ kind: 'checking' }); setAttempt((n) => n + 1); }}>Try again</Button>
          </>
        )}
        {phase.kind === 'join' && <JoinForm actions={actions} onJoined={onJoined} notice={phase.notice} />}
        {phase.kind === 'start' && (
          <StartStep onElsewhere={() => setPhase({ kind: 'elsewhere' })} onFresh={() => setPhase({ kind: 'create' })} />
        )}
        {phase.kind === 'elsewhere' && (
          <ElsewhereStep actions={actions} onVault={() => setPhase({ kind: 'join' })} onBack={() => setPhase({ kind: 'start' })} />
        )}
        {phase.kind === 'create' && (
          <CreateForm actions={actions} onPrepared={(pending, recoveryKey) => setPhase({ kind: 'recovery', pending, recoveryKey })} />
        )}
        {phase.kind === 'recovery' && (
          <RecoveryStep
            actions={actions}
            pending={phase.pending}
            recoveryKey={phase.recoveryKey}
            onCreated={onCreated}
            onVaultExists={() => setPhase({ kind: 'join', notice: VAULT_EXISTS })}
          />
        )}
      </div>
    </main>
  );
}

/** A heading that takes focus when its step appears, so a screen reader starts there. */
function FocusedTitle({ children }: { children: string }): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus(), []);
  return <Title level={1} ref={heading} tabIndex={-1}>{children}</Title>;
}

/** An empty server: the notes usually live in an app already, and the vault must start there to keep them. */
function StartStep({ onElsewhere, onFresh }: { onElsewhere(): void; onFresh(): void }): ReactElement {
  return (
    <div className="unlock__form">
      <FocusedTitle>Set up sync</FocusedTitle>
      <p className="unlock__line">This server has no vault yet. Are your notes already in Annoto on another device?</p>
      <Button onClick={onElsewhere}>Yes, they're on another device</Button>
      <Button variant="secondary" onClick={onFresh}>No, start fresh here</Button>
    </div>
  );
}

function ElsewhereStep({ actions, onVault, onBack }: { actions: Pick<UnlockActions, 'getVault'>; onVault(): void; onBack(): void }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const check = async () => {
    setBusy(true);
    setNotice('');
    try {
      if (await actions.getVault()) return onVault();
      setNotice('No vault yet.');
    } catch {
      setNotice("Can't reach the server. Try again.");
    }
    setBusy(false);
  };

  return (
    <div className="unlock__form">
      <FocusedTitle>Create the vault there</FocusedTitle>
      <p className="unlock__line">
        On the device with your notes, open Annoto, go to Settings › Sync, connect to this server and create the vault.
        Then check again here.
      </p>
      {notice && <p className="unlock__note" role="status">{notice}</p>}
      <Button disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check again'}</Button>
      <Button variant="ghost" disabled={busy} onClick={onBack}>Back</Button>
    </div>
  );
}

interface JoinFormProps {
  actions: Pick<UnlockActions, 'join'>;
  onJoined(v: StoredVault): void;
  notice?: string;
  copy?: JoinCopy;
  level?: Level;
}

export function JoinForm({ actions, onJoined, notice, copy = UNLOCK_COPY, level = 1 }: JoinFormProps): ReactElement {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current || !passphrase) return;
    inFlight.current = true;
    const attempt = passphrase;
    setBusy(true);
    setError('');
    setPassphrase('');
    try {
      onJoined(await actions.join(attempt));
    } catch (err) {
      setError(joinErrorText(err));
      inFlight.current = false;
      setBusy(false);
      requestAnimationFrame(() => field.current?.focus());
    }
  };

  return (
    <form className="unlock__form" onSubmit={(e) => void submit(e)}>
      <Title level={level}>{copy.title}</Title>
      {notice && <p className="unlock__note" role="status">{notice}</p>}
      <p className="unlock__line">{copy.line}</p>
      <Input
        ref={field}
        label="Passphrase"
        type="password"
        autoComplete="current-password"
        autoFocus
        hint="Not the server password: the one chosen when the vault was created."
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
        disabled={busy}
      />
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy || !passphrase}>{busy ? copy.busy : copy.submit}</Button>
    </form>
  );
}

interface CreateFormProps {
  actions: Pick<UnlockActions, 'prepare'>;
  onPrepared(p: PendingVault, recoveryKey: string): void;
  /** What the person should know before creating (default: a device with notes can't join it later). */
  note?: string;
  level?: Level;
}

export function CreateForm({ actions, onPrepared, note = CREATE_WARNING, level = 1 }: CreateFormProps): ReactElement {
  const [passphrase, setPassphrase] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const length = passphraseLength(passphrase);
  const tooShort = length > 0 && length < MIN_PASSPHRASE;
  const mismatch = again.length > 0 && !samePassphrase(again, passphrase);
  const ready = length >= MIN_PASSPHRASE && samePassphrase(again, passphrase) && !busy;
  const inFlight = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    const chosen = passphrase;
    setBusy(true);
    setError('');
    try {
      const { pending, recoveryKey } = await actions.prepare(chosen);
      setPassphrase('');
      setAgain('');
      onPrepared(pending, recoveryKey);
    } catch {
      setError('Could not create the keys. Try again.');
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <form className="unlock__form" onSubmit={(e) => void submit(e)}>
      <Title level={level}>Create the vault</Title>
      <p className="unlock__note">{note}</p>
      <p className="unlock__line">
        The passphrase encrypts your notes before they leave this device. Make it different from the server password,
        which the server knows.
      </p>
      <Input
        label="Passphrase"
        type="password"
        autoComplete="new-password"
        autoFocus
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
        hint={`At least ${MIN_PASSPHRASE} characters. ${GUESS_WARNING}`}
        error={tooShort ? `Use at least ${MIN_PASSPHRASE} characters.` : undefined}
        disabled={busy}
      />
      <Input
        label="Repeat passphrase"
        type="password"
        autoComplete="new-password"
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        error={mismatch ? 'The passphrases differ.' : undefined}
        disabled={busy}
      />
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <Button type="submit" disabled={!ready}>{busy ? 'Creating…' : 'Create vault'}</Button>
    </form>
  );
}

interface RecoveryStepProps {
  actions: Pick<UnlockActions, 'commit'>;
  pending: PendingVault;
  recoveryKey: string;
  onCreated(v: StoredVault, key: string): void;
  onVaultExists(): void;
  level?: Level;
}

export function RecoveryStep({ actions, pending, recoveryKey, onCreated, onVaultExists, level = 1 }: RecoveryStepProps): ReactElement {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Why the last Continue failed; empty when it did not. */
  const [failure, setFailure] = useState('');
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // The form that had focus is gone: the heading takes it, so a screen reader starts at the key.
  // A layout effect, so focus moves in the same commit that shows the step, never a frame later.
  useLayoutEffect(() => heading.current?.focus(), []);

  /** On a phone the key is long to type out: the clipboard, when the browser allows it. */
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };

  const commit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure('');
    try {
      onCreated(await actions.commit(pending), recoveryKey);
    } catch (err) {
      inFlight.current = false;
      setBusy(false);
      if (err instanceof VaultExistsError) onVaultExists();
      else setFailure(err instanceof BackupError ? err.message : 'Could not finish creating the vault. Check the connection and try again.');
    }
  };

  return (
    <div className="unlock__form">
      <Title level={level} ref={heading} tabIndex={-1}>Save your recovery key</Title>
      <p className="unlock__line">It is shown once. Without it and the passphrase, the notes cannot be recovered.</p>
      <p className="unlock__key" aria-label="Recovery key">{recoveryKey}</p>
      <Button variant="secondary" onClick={() => void copy()}>{copied === 'yes' ? 'Copied' : 'Copy'}</Button>
      <p className="unlock__sr" role="status">{copied === 'yes' ? 'Recovery key copied' : ''}</p>
      {copied === 'failed' && <p className="unlock__error" role="alert">Couldn't copy it. Select the key and copy it.</p>}
      <Checkbox checked={saved} onChange={(e) => setSaved(e.target.checked)} label="I saved it" disabled={busy} />
      {failure && <p className="unlock__error" role="alert">{failure}</p>}
      <Button disabled={!saved || busy} onClick={() => void commit()}>
        {busy ? 'Creating…' : failure ? 'Try again' : 'Continue'}
      </Button>
    </div>
  );
}
