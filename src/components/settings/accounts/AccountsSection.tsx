import { useState, type ReactElement } from 'react';
import { Plug, Plus } from 'lucide-react';
import { setAiSettings } from '../../../lib/ai/client';
import { useFeedSelector, useFeedStoreApi } from '../../../stores/FeedContext';
import { useNow } from '../../home/useNow';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { SettingRow } from '../SettingRow';
import { AccountRow } from './AccountRow';
import { AddAccount } from './AddAccount';

/** How often a row's "5 min ago" moves on. */
const AGO_TICK_MS = 30_000;
const EVERY: readonly (readonly [number, string])[] = [[15, '15 minutes'], [30, '30 minutes'], [60, 'hour'], [120, '2 hours'], [240, '4 hours']];

/**
 * Settings › Home, first: the AI accounts that fill the Home, on this computer. Any number, from any provider, each with
 * the chats, mailboxes and trackers it may read.
 */
export function AccountsSection(): ReactElement {
  const feed = useFeedStoreApi();
  const accounts = useFeedSelector((s) => s.accounts);
  const runs = useFeedSelector((s) => s.runs);
  const intervalMin = useFeedSelector((s) => s.intervalMin);
  const now = useNow(AGO_TICK_MS).getTime();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveEvery = async (minutes: number) => {
    try {
      feed.getState().setIntervalMin((await setAiSettings(minutes)).intervalMin);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // A number set by hand in an earlier version keeps its place in the list.
  const every = EVERY.some(([m]) => m === intervalMin) ? EVERY : [...EVERY, [intervalMin, `${intervalMin} minutes`] as const].sort((a, b) => a[0] - b[0]);

  return (
    <>
      <h3 className="settings__sub">Accounts</h3>
      <p className="settings__text">
        The AI you already use reads your chat, email and task tracker, and lists here who is waiting on you. Add as many accounts as you
        have. Claude and ChatGPT are only given what reads: they never send, reply or delete.
      </p>
      {accounts.length === 0 ? (
        <EmptyState framed icon={<Plug />} title="No account yet" hint="It takes a minute: pick your AI and sign in in the browser."
          action={<Button variant="primary" size="sm" onClick={() => setAdding(true)}>Add an account</Button>} />
      ) : (
        <>
          <ul className="setup-list acc-list" aria-label="Accounts">
            {accounts.map((a) => <AccountRow key={a.id} account={a} run={runs[a.id]} now={now} />)}
            <SettingRow name={<label htmlFor="settings-home-every">Read them every</label>} about="While Annoto’s window is open. Each reading uses a little of your plan">
              <Select id="settings-home-every" size="sm" value={intervalMin} onChange={(e) => void saveEvery(Number(e.target.value))}>
                {every.map(([m, text]) => <option key={m} value={m}>{text}</option>)}
              </Select>
            </SettingRow>
          </ul>
          <div className="acc-add"><Button variant="secondary" size="sm" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" />Add another account</Button></div>
        </>
      )}
      {error ? <p className="settings__error" role="alert">{error}</p> : null}
      {adding ? <AddAccount onClose={() => setAdding(false)} /> : null}
    </>
  );
}
