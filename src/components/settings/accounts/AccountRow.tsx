import { useEffect, useState, type ReactElement } from 'react';
import { cancelSignIn, lookAgain, removeAccount, setConnector, setRole, signInAgain, type AiAccount, type AiConnector } from '../../../lib/ai/client';
import { accountName, canSignInAgain } from '../../../lib/ai/accounts';
import { ageText } from '../../../lib/calendar/today';
import { sourceFor } from '../../../lib/feed/source';
import type { RefreshStatus } from '../../../lib/feed/types';
import { openExternal } from '../../../lib/openExternal';
import { useFeedStoreApi } from '../../../stores/FeedContext';
import { Button } from '../../ui/Button';
import { MoreMenu } from '../../ui/MoreMenu';
import { Switch } from '../../ui/Switch';
import { SettingRow, StatusMark, type Tone } from '../SettingRow';
import { CommandForm } from './CommandForm';
import { RolePicker } from './RolePicker';

/** Where each provider lets the person connect a chat, a mailbox or a tracker to their account. */
const CONNECT_AT = { claude: 'https://claude.ai/settings/connectors', chatgpt: 'https://chatgpt.com/apps' } as const;

type Busy = 'looking' | 'signing' | null;

function status(account: AiAccount, run: RefreshStatus | undefined, busy: Busy, now: number): { tone: Tone; about: string } {
  const nothing = { tone: 'todo', about: 'Nothing to read yet: turn on a source below, or connect one' } as const;
  const sources = account.provider !== 'command' && account.looked ? account.connectors : null;
  if (busy === 'looking') return { tone: 'busy', about: 'Looking at what is connected…' };
  if (busy === 'signing') return { tone: 'busy', about: 'Finish signing in in your browser…' };
  if (run?.state === 'running') return { tone: 'busy', about: 'Reading now…' };
  if (sources && !sources.some((c) => c.on)) return nothing;
  if (run?.state === 'error') return { tone: 'todo', about: canSignInAgain(run.error) ? run.error! : `Could not read: ${run.error ?? 'no reason given'}` };
  if (sources && !sources.some((c) => c.on && c.ready)) return nothing;
  if (run?.state === 'ok' && run.at) return { tone: 'ok', about: `Read ${ageText(Math.max(0, now - Date.parse(run.at)))} ago` };
  return { tone: 'ok', about: 'Ready' };
}

/** One account: who it is, how its last reading went, and a switch for each thing connected to it. */
export function AccountRow({ account, run, now }: { account: AiAccount; run: RefreshStatus | undefined; now: number }): ReactElement {
  const feed = useFeedStoreApi();
  const [busy, setBusy] = useState<Busy>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { tone, about } = status(account, run, busy, now);
  // Leaving the page gives the sign-in up: nothing would show it is still open.
  useEffect(() => (busy === 'signing' ? () => void cancelSignIn() : undefined), [busy]);

  /** Runs a change and shows what it made of the account; false when it failed. */
  const act = async (change: () => Promise<AiAccount | void>): Promise<boolean> => {
    setError(null);
    try {
      const next = await change();
      const { accounts, setAccounts } = feed.getState();
      setAccounts(next ? accounts.map((a) => (a.id === next.id ? next : a)) : accounts.filter((a) => a.id !== account.id));
      return true;
    } catch (e) {
      if (String(e) !== 'Cancelled') setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };
  const look = async () => {
    if (busy) return;
    setBusy('looking');
    await act(() => lookAgain(account.id));
    setBusy(null);
  };
  const signIn = async () => {
    setBusy('signing');
    const done = await act(() => signInAgain(account.id));
    setBusy(null);
    if (done) void feed.getState().refreshNow(account.id);
  };
  // The app knows the change before the rows go: a reading still writing is refused from then on.
  const turn = async (c: AiConnector, on: boolean) => {
    if (!(await act(() => setConnector(account.id, c.id, on)))) return;
    if (on) void feed.getState().refreshNow(account.id);
    else await feed.getState().forgetSources(account.id, sourceFor(c.source, account.id));
  };
  const remove = async () => {
    if (await act(() => removeAccount(account.id))) await feed.getState().forgetSources(account.id);
  };

  const connectors = [...account.connectors].sort((a, b) => Number(b.on && b.ready) - Number(a.on && a.ready) || Number(b.ready) - Number(a.ready) || a.name.localeCompare(b.name));
  const extra = (
    <>
      {account.provider === 'command' ? (
        editing ? <CommandForm account={account} onDone={() => setEditing(false)} /> : <code className="acc-command">{account.command}</code>
      ) : (
        <>
          <ul className="acc-sources" aria-label={`What ${accountName(account)} reads`}>
            {connectors.map((c) => (
              <li key={c.id}>
                <Switch label={c.ready ? c.name : `${c.name} · not connected`} checked={c.on && c.ready} disabled={!c.ready} onChange={(e) => void turn(c, e.target.checked)} />
              </li>
            ))}
          </ul>
          <div className="setup-row__actions">
            {busy === 'signing' ? <Button variant="secondary" size="sm" onClick={() => void cancelSignIn()}>Cancel</Button>
              : canSignInAgain(run?.state === 'error' ? run.error : error) ? <Button variant="secondary" size="sm" onClick={() => void signIn()}>Sign in again</Button> : null}
            <Button variant="ghost" size="sm" onClick={() => openExternal(CONNECT_AT[account.provider as 'claude' | 'chatgpt'])}>Connect Slack, email, a tracker… ↗</Button>
            <Button variant="ghost" size="sm" aria-disabled={busy !== null} onClick={() => void look()}>Check again</Button>
          </div>
        </>
      )}
      {error ? <p className="settings__error" role="alert">{error}</p> : null}
    </>
  );

  return (
    <SettingRow lead={<StatusMark tone={tone} />} name={accountName(account)} about={about} extra={extra}>
      <RolePicker account={account} onPick={(role) => void act(() => setRole(account.id, role))} />
      <MoreMenu label={`More for ${accountName(account)}`} items={[
        { id: 'read', label: 'Read now', onSelect: () => void feed.getState().refreshNow(account.id) },
        ...(account.provider === 'command' ? [{ id: 'edit', label: 'Edit the command', onSelect: () => setEditing(true) }] : []),
        { id: 'remove', label: 'Remove account', danger: true, separated: true, onSelect: () => void remove() },
      ]} />
    </SettingRow>
  );
}
