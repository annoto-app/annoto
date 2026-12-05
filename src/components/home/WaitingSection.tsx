import { useEffect, useRef, useState, type ReactElement } from 'react';
import { AtSign, Mail, MessageSquare, Plug, RefreshCw, UserCheck } from 'lucide-react';
import { FileText, Hash } from '../../lib/icons/ui';
import { DueBadge } from '../ui/DueBadge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { IconButton } from '../ui/IconButton';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';
import { useIsWebBuild } from '../../stores/syncController';
import type { FeedItem } from '../../lib/feed/types';
import { aiName, sourceLabel, syncLabel } from '../../lib/feed/syncLabel';
import { todayIso } from '../../lib/date/day';
import { initials, waitingRows, type PersonRow } from '../../lib/home/waiting';
import { askProject } from '../../lib/home/askProject';
import { LOCAL_SOURCE } from '../../lib/home/promises';
import { replyFor, type Openers } from './reply';
import { FeedActions } from './FeedActions';
import { useNow } from './useNow';
import { dismissToast, showToast, undoKeyHint } from '../toast/toastStore';

const PEOPLE_CAP = 6;
const TICK_MS = 60_000;
const RUNNING_TICK_MS = 1_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const UNDO_MS = 5_000;
/** Set on this device when the person said "Not now" to connecting an AI: the card becomes one quiet line. */
const NOT_NOW_KEY = 'annoto-home-ai-not-now';

function readNotNow(): boolean {
  try {
    return localStorage.getItem(NOT_NOW_KEY) === '1';
  } catch {
    return false;
  }
}
const WHEN = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Compact waiting time and its spoken form: `5h` / "5 hours". */
function waitTime(ms: number): [string, string] {
  if (ms < HOUR) {
    const m = Math.max(0, Math.floor(ms / 60_000));
    return [`${m}m`, plural(m, 'minute')];
  }
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    return [`${h}h`, plural(h, 'hour')];
  }
  const d = Math.floor(ms / DAY);
  return [`${d}d`, plural(d, 'day')];
}

function SourceIcon({ item, size = 13 }: { item: FeedItem; size?: number }): ReactElement {
  if (item.source === LOCAL_SOURCE) return <FileText size={size} aria-hidden="true" />;
  if (item.source === 'gmail') return <Mail size={size} aria-hidden="true" />;
  if (item.source === 'slack') return item.where === 'DM' ? <AtSign size={size} aria-hidden="true" /> : <Hash size={size} aria-hidden="true" />;
  return <MessageSquare size={size} aria-hidden="true" />;
}

function Actions({ item, today, open }: { item: FeedItem; today: string; open: Openers }): ReactElement {
  const feed = useFeedStoreApi();
  return (
    <FeedActions
      item={item}
      today={today}
      onToday={() => void feed.getState().toDaily(item.id)}
      onSchedule={(date) => void feed.getState().toTask(item.id, date)}
      onDone={() => void feed.getState().dismiss(item.id)}
      onSnooze={() => void feed.getState().snooze(item.id)}
      onReply={replyFor(item, open)}
    />
  );
}

export function WaitTime({ ms }: { ms: number | null }): ReactElement {
  if (ms === null) return <span />;
  const [short, spoken] = waitTime(ms);
  return <span className={ms >= DAY ? 'home-wait home-wait--long' : 'home-wait'} aria-label={`waiting ${spoken}`}>{short}</span>;
}

function ProjectChip({ item, items }: { item: FeedItem; items: FeedItem[] }): ReactElement | null {
  const project = askProject(item, items);
  return project ? <span className="home-chip home-chip--project">{project.name}</span> : null;
}

/** When a promise is due: the app's one due chip. */
function Due({ item, today }: { item: FeedItem; today: string }): ReactElement | null {
  return item.due ? <><span className="home-sr">due </span><DueBadge due={item.due} today={today} /></> : null;
}

/**
 * An ask's thread, shown when its person is opened (LifeOS history, B + C): a short timeline —
 * how and when it was asked, with the quote; then the latest message, when there was one.
 */
function Details({ item, now }: { item: FeedItem; now: Date }): ReactElement {
  const ask = item.data.kind === 'ask' ? item.data : null;
  const source = sourceLabel(item.source);
  const ago = (iso: string) => `${waitTime(now.getTime() - Date.parse(iso))[1]} ago`;
  const asked = ask?.askedAt ?? null;
  // Later activity in the thread, when the AI said and it is at least an hour after the ask.
  const latest = asked && Date.parse(item.lastActivityAt) - Date.parse(asked) >= HOUR ? item.lastActivityAt : null;
  const how = [
    item.where && item.where !== source ? `${source} · ${item.where}` : source,
    ask?.whoOrg,
    asked ? WHEN.format(new Date(asked)) : null,
    asked ? ago(asked) : null,
    ask?.related.length ? ask.related.join(', ') : null,
  ].filter(Boolean).join(' · ');
  return (
    <ol className="home-thread">
      <li className="home-thread__step">
        <p className="home-thread__how"><SourceIcon item={item} />{how}</p>
        {ask?.excerpt ? <p className="home-thread__quote">“{ask.excerpt}”</p> : null}
      </li>
      {latest ? (
        <li className="home-thread__step"><p className="home-thread__how">Latest message · {ago(latest)}</p></li>
      ) : null}
    </ol>
  );
}

interface PersonProps { row: PersonRow; items: FeedItem[]; today: string; now: Date; open: Openers }

/**
 * One line per person: who (the avatar badge says where from), how many more asks, what they
 * ask, the project, how long they have waited; actions on hover. A click opens the details.
 */
function Person({ row, items, today, now, open: openers }: PersonProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [first, ...rest] = row.asks;
  return (
    <li className="home-person">
      <div className="home-person__line">
        <span className="home-av" aria-hidden="true">
          {initials(row.who)}
          <span className="home-av__src"><SourceIcon item={first} size={9} /></span>
          {row.urgent ? <span className="home-av__urgent" /> : null}
        </span>
        <button type="button" className={open ? 'home-person__main' : 'home-person__main home-trunc'} aria-expanded={open} data-home-row="" data-ask={first.id} onClick={() => setOpen((o) => !o)}>
          {row.urgent ? <span className="home-sr">urgent </span> : null}
          <span className="home-person__who">{row.who}</span>
          <span className="home-sr"> via {sourceLabel(first.source)}</span>
          {rest.length > 0 ? <><span className="home-plus" aria-hidden="true">+{rest.length}</span><span className="home-sr"> and {rest.length} more</span></> : null}{' '}
          <span className="home-ask">{first.title}</span>
        </button>
        <span className="home-person__tags"><Due item={first} today={today} /><ProjectChip item={first} items={items} /></span>
        <WaitTime ms={row.waitingMs} />
        <Actions item={first} today={today} open={openers} />
      </div>
      {open ? (
        <>
          <Details item={first} now={now} />
          {rest.length > 0 ? (
            <ul className="home-person__more">
              {rest.map((a) => {
                const at = a.data.kind === 'ask' ? a.data.askedAt : null;
                return (
                  <li key={a.id}>
                    <div className="home-person__line home-person__line--sub">
                      <span />
                      <p className="home-person__text home-trunc"><span className="home-ask">{a.title}</span></p>
                      <span className="home-person__tags"><Due item={a} today={today} /><ProjectChip item={a} items={items} /></span>
                      <WaitTime ms={at ? now.getTime() - Date.parse(at) : null} />
                      <Actions item={a} today={today} open={openers} />
                    </div>
                    <Details item={a} now={now} />
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

interface EmptyProps {
  refreshCommand: string;
  intervalMin: number;
  claudePath: string | null;
  /** The web build: the AI connects only to the desktop app, and only that runs the refresh command. */
  web: boolean;
  /** The person said "Not now": one quiet line instead of the card, until an AI is set up. */
  notNow: boolean;
  /** Rows already show (promises from the person's notes): an AI would add the rest. */
  hasRows: boolean;
  onNotNow(): void;
  onRefresh(): void;
  onUseClaude(): void;
  onConnect(): void;
}

/** Nothing has come back yet: say who Annoto will ask, or the quickest way to set that up. */
function Empty({ web, refreshCommand, intervalMin, claudePath, notNow, hasRows, onNotNow, onRefresh, onUseClaude, onConnect }: EmptyProps): ReactElement {
  const who = hasRows ? 'who is waiting in chat and email' : 'who is waiting on you';
  const later = <Button variant="ghost" size="sm" onClick={onNotNow}>Not now</Button>;
  if (notNow && !refreshCommand) {
    // Parked by "Not now": the same line, unframed, with one way back.
    return web
      ? <EmptyState icon={<Plug />} title={`Connect an AI in the desktop app to see ${who}`} />
      : <EmptyState data-home-later="" icon={<Plug />} title={`Connect an AI to see ${who}`}
          action={<Button variant="ghost" size="sm" onClick={onConnect}>Connect an AI</Button>} />;
  }
  if (web) {
    return (
      <EmptyState framed data-home-setup="" icon={<Plug />} title={`Connect an AI in the desktop app to see ${who}`}
        hint="Your AI writes this list through the desktop app from the chat, email and task tracker you connect. It shows here too." action={later} />
    );
  }
  if (refreshCommand) {
    return (
      <EmptyState framed data-home-setup="" icon={<RefreshCw />} title={`Ready to ask ${aiName(refreshCommand)}`}
        hint={`Annoto asks it while this window is open, at most every ${intervalMin} minutes.`}
        action={<Button variant="primary" size="sm" onClick={onRefresh}>Refresh now</Button>} />
    );
  }
  if (claudePath) {
    return (
      <EmptyState framed data-home-setup="" icon={<Plug />} title={`See ${who} with Claude Code`}
        hint="Annoto asks it with your own Slack, Gmail and ClickUp connectors while this window is open. It cannot read your notes."
        action={<>
          <Button variant="primary" size="sm" onClick={onUseClaude}>Use Claude Code</Button>
          <Button variant="secondary" size="sm" onClick={onConnect}>Other AI…</Button>
          {later}
        </>} />
    );
  }
  return (
    <EmptyState framed data-home-setup="" icon={<Plug />} title={`Connect an AI to see ${who}`}
      hint="It reads the chat, email and task tracker you connect, and lists who is waiting on you, your tasks and projects."
      action={<><Button variant="secondary" size="sm" onClick={onConnect}>Connect an AI</Button>{later}</>} />
  );
}

interface Props extends Openers {
  onConnect(): void;
}

/** "Waiting on you" (LifeOS spec §4.3): one row per person, with the refresh line. */
export function WaitingSection({ openExternal, openNote, onConnect }: Props): ReactElement {
  const items = useFeedSelector((s) => s.items);
  const syncs = useFeedSelector((s) => s.syncs);
  const error = useFeedSelector((s) => s.error);
  const refresh = useFeedSelector((s) => s.refresh);
  const refreshCommand = useFeedSelector((s) => s.refreshCommand);
  const intervalMin = useFeedSelector((s) => s.intervalMin);
  const claudePath = useFeedSelector((s) => s.claudePath);
  const lastDone = useFeedSelector((s) => s.lastDone);
  const feed = useFeedStoreApi();
  const web = useIsWebBuild();
  // Undo stays for a few seconds, then the ask is done (or snoozed) for good (also when the Home closes before).
  useEffect(() => {
    if (!lastDone) return;
    const id = showToast({
      key: 'home-done',
      tone: 'done',
      text: `${lastDone.who ? `${lastDone.who} · ` : ''}${lastDone.until ? 'snoozed until tomorrow' : 'done'}`,
      duration: UNDO_MS,
      action: { label: 'Undo', hint: undoKeyHint(), run: () => void feed.getState().undoDone() },
      onClose: () => { if (feed.getState().lastDone === lastDone) feed.getState().clearDone(); },
    });
    return () => dismissToast(id);
  }, [lastDone, feed]);
  const [allPeople, setAllPeople] = useState(false);
  const [notNow, setNotNow] = useState(readNotNow);
  const section = useRef<HTMLElement>(null);
  const sayNotNow = () => {
    // From the keyboard, focus goes on to the parked line's button rather than off the page.
    const fromCard = section.current?.querySelector('[data-home-setup]')?.contains(document.activeElement) ?? false;
    setNotNow(true);
    try { localStorage.setItem(NOT_NOW_KEY, '1'); } catch { /* storage blocked: the line holds until the app closes */ }
    if (fromCard) requestAnimationFrame(() => section.current?.querySelector<HTMLElement>('[data-home-later] button')?.focus());
  };
  // Seconds while a run is going, so its elapsed time visibly moves.
  const now = useNow(refresh.state === 'running' ? RUNNING_TICK_MS : TICK_MS);
  const today = todayIso();
  const sync = syncLabel(syncs, now, intervalMin, refresh, aiName(refreshCommand));
  const rows = waitingRows(items, now);
  const shown = allPeople ? rows : rows.slice(0, PEOPLE_CAP);
  const refreshNow = () => void feed.getState().refreshNow();
  const open: Openers = { openExternal, openNote };

  return (
    <section ref={section} className="home-sec" aria-labelledby="home-waiting">
      <div className="home-sec__h">
        <h2 id="home-waiting" className="home-sec__title" tabIndex={-1}>
          Waiting on you{rows.length > 0 ? <span className="home-sec__count">{rows.length}</span> : null}
        </h2>
        {/* Never synced: the empty card below carries the one call to action, so no second set up here. */}
        {sync.tone !== 'never' ? (
          <div className="home-sync">
            <p className={`home-sync__text home-sync__text--${sync.tone}`}>{sync.text}</p>
            {/* No command: Annoto has no AI to ask yet, so ↻ leads to setting one up. Neither works on the web. */}
            {web ? null : (
              <>
                <IconButton size="sm" label="Refresh" disabled={sync.tone === 'running'} onClick={refreshCommand ? refreshNow : onConnect}>
                  <RefreshCw size={14} />
                </IconButton>
                <Button variant="ghost" size="sm" leadingIcon={<Plug size={14} />} onClick={onConnect}>Connect an AI</Button>
              </>
            )}
          </div>
        ) : null}
      </div>
      {sync.tone === 'error' && refresh.error ? (
        <details className="home-sync__details">
          <summary>Details</summary>
          <pre>{refresh.error}</pre>
        </details>
      ) : null}
      {error ? <p className="home-alert" role="alert">Couldn't update the list: {error}</p> : null}

      {/* Promises from the person's notes come without an AI: they show before the card that offers one. */}
      {rows.length > 0 ? (
        <ul className="home-list home-people">
          {shown.map((row) => <Person key={row.key} row={row} items={items} today={today} now={now} open={open} />)}
        </ul>
      ) : null}
      {!allPeople && rows.length > PEOPLE_CAP ? (
        <button type="button" className="home-more" onClick={() => setAllPeople(true)}>+{rows.length - PEOPLE_CAP} more people</button>
      ) : null}
      {sync.tone === 'never' ? (
        <Empty
          web={web}
          refreshCommand={refreshCommand}
          intervalMin={intervalMin}
          claudePath={claudePath}
          notNow={notNow}
          hasRows={rows.length > 0}
          onNotNow={sayNotNow}
          onRefresh={refreshNow}
          onUseClaude={() => void feed.getState().enableClaudeCode()}
          onConnect={onConnect}
        />
      ) : rows.length === 0 && syncs.length > 0 ? (
        <EmptyState icon={<UserCheck />} title="Nobody is waiting on you" />
      ) : null}

    </section>
  );
}
