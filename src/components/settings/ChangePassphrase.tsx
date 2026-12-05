import { useRef, useState, type FormEvent, type ReactElement } from 'react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { MIN_PASSPHRASE, passphraseLength, samePassphrase, WrongSecretError } from '../../lib/sync/crypto';
import { isNetworkError } from '../../lib/sync/transport';
import { PassphraseChangedElsewhereError } from '../../lib/sync/vault';
import { SettingRow } from './SettingRow';

function errorText(e: unknown): string {
  if (e instanceof WrongSecretError) return 'The current passphrase is wrong.';
  if (e instanceof PassphraseChangedElsewhereError) return 'The passphrase was changed on another device. Use that one as the current passphrase.';
  if (isNetworkError(e)) return "Can't reach the server. Try again when you're online.";
  return `Couldn't change the passphrase: ${e instanceof Error ? e.message : String(e)}`;
}

/** Settings › Sync, both builds: wraps the vault key under a new passphrase (vault.ts changeVaultPassphrase).
 *  A settings row: the caller puts it in a `setup-list`. */
export function ChangePassphrase({ change }: { change(current: string, next: string): Promise<void> }): ReactElement {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  const length = passphraseLength(next);
  const tooShort = length > 0 && length < MIN_PASSPHRASE;
  const mismatch = again.length > 0 && !samePassphrase(again, next);
  const ready = current.length > 0 && length >= MIN_PASSPHRASE && samePassphrase(again, next) && !busy;

  const close = () => {
    setOpen(false);
    setCurrent('');
    setNext('');
    setAgain('');
    setError('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await change(current, next);
      close();
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    }
    inFlight.current = false;
    setBusy(false);
  };

  const about = done
    ? <span role="status">Passphrase changed. Your other devices keep syncing; use the new passphrase the next time one asks for it.</span>
    : 'Opens the vault on a new device. Changing it keeps your other devices syncing.';
  if (!open) {
    return (
      <SettingRow name="Passphrase" about={about}>
        <Button variant="secondary" size="sm" aria-label="Change passphrase" onClick={() => { setDone(false); setOpen(true); }}>Change…</Button>
      </SettingRow>
    );
  }

  const form = (
    <form className="setup-row__more setup-row__form unlock__form" onSubmit={(e) => void submit(e)}>
      <Input label="Current passphrase" type="password" autoComplete="current-password" autoFocus value={current}
        onChange={(e) => setCurrent(e.target.value)} disabled={busy} />
      <Input label="New passphrase" type="password" autoComplete="new-password" value={next}
        onChange={(e) => setNext(e.target.value)} hint={`At least ${MIN_PASSPHRASE} characters.`}
        error={tooShort ? `Use at least ${MIN_PASSPHRASE} characters.` : undefined} disabled={busy} />
      <Input label="Repeat new passphrase" type="password" autoComplete="new-password" value={again}
        onChange={(e) => setAgain(e.target.value)} error={mismatch ? 'The passphrases differ.' : undefined} disabled={busy} />
      {error && <p className="unlock__error" role="alert">{error}</p>}
      <div className="setup-row__actions">
        <Button variant="ghost" type="button" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={!ready}>{busy ? 'Saving…' : 'Save passphrase'}</Button>
      </div>
    </form>
  );
  return <SettingRow name="Passphrase" about="Type the current passphrase, then the new one twice." extra={form} />;
}
