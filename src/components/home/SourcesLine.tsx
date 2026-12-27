import { useRef, useState, type ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import { ChevronDown } from '../../lib/icons/ui';
import { accountName } from '../../lib/ai/accounts';
import { accountOf } from '../../lib/feed/source';
import { isFailing, sourceLines, type SourceLine, type SyncTone } from '../../lib/feed/syncLabel';
import { useFeedSelector } from '../../stores/FeedContext';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Popover } from '../ui/Popover';

interface Props {
  tone: SyncTone;
  text: string;
  now: Date;
  onRefresh(): void;
  /** Settings › Home, where the accounts are. */
  onSettings(): void;
}

function Sources({ title, lines, failed }: { title: string; lines: SourceLine[]; failed?: boolean }): ReactElement {
  return (
    <section className="home-from__acct">
      <p className="home-from__who">{title}</p>
      {failed ? <p className="home-wait--long">Its last reading failed</p> : null}
      {lines.length === 0 ? (failed ? null : <p>Nothing read yet</p>) : (
        <ul>
          {lines.map((s) => (
            <li key={s.source}>
              <span className="home-from__name">{s.name}</span>
              <span className="home-trunc">{s.account ?? ''}</span>
              <span className={s.stale ? 'home-wait home-wait--long' : 'home-wait'}>{s.age}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Where the AI's rows come from: how fresh they are and whose account, in one line; click for each account with what it
 * reads and when it last did.
 */
export function SourcesLine({ tone, text, now, onRefresh, onSettings }: Props): ReactElement {
  const syncs = useFeedSelector((s) => s.syncs);
  const intervalMin = useFeedSelector((s) => s.intervalMin);
  const accounts = useFeedSelector((s) => s.accounts);
  const runs = useFeedSelector((s) => s.runs);
  const failed = useFeedSelector((s) => (tone === 'error' ? s.refresh.account : undefined));
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const lines = sourceLines(syncs, now, intervalMin);
  const known = new Set(accounts.map((a) => a.id));
  // Brought by an AI the person connected by hand, or by an account on another of their devices.
  const others = lines.filter((l) => !known.has(accountOf(l.source)));
  const who = accounts.find((a) => a.id === failed)?.email ?? (accounts.length > 1 ? `${accounts.length} accounts` : (accounts[0]?.email ?? null));

  return (
    <div className="home-sync">
      <span className="home-sync__where">
        <button ref={trigger} type="button" className={`home-sync__text home-sync__text--${tone}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
          <span className="home-trunc">{text}{who && tone !== 'running' ? ` · ${who}` : ''}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
        {open ? (
          <Popover label="Where this comes from" align="end" onClose={(refocus) => { setOpen(false); if (refocus) trigger.current?.focus(); }}>
            <div className="home-from">
              {accounts.map((a) => <Sources key={a.id} title={a.role ? `${a.role} · ${accountName(a)}` : accountName(a)} failed={isFailing(syncs, runs[a.id], a.id)} lines={lines.filter((l) => accountOf(l.source) === a.id)} />)}
              {others.length > 0 ? <Sources title={accounts.length > 0 ? 'Somewhere else' : (syncs.find((s) => s.clientName)?.clientName ?? 'Your AI')} lines={others} /> : null}
              <Button variant="ghost" size="sm" autoFocus onClick={() => { setOpen(false); onSettings(); }}>Accounts and sources</Button>
            </div>
          </Popover>
        ) : null}
      </span>
      {accounts.length > 0 ? <IconButton size="sm" label="Refresh" disabled={tone === 'running'} onClick={onRefresh}><RefreshCw size={14} /></IconButton> : null}
    </div>
  );
}
