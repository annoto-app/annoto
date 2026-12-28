import { useState, type ReactElement } from 'react';
import { AtSign, Mail, MessageSquare } from 'lucide-react';
import { FileText, Hash } from '../../lib/icons/ui';
import { DueBadge } from '../ui/DueBadge';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';
import { isThread, type FeedItem } from '../../lib/feed/types';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { accountOf, baseSource } from '../../lib/feed/source';
import { initials, type PersonRow } from '../../lib/home/waiting';
import { askProject } from '../../lib/home/askProject';
import { LOCAL_SOURCE } from '../../lib/home/promises';
import { replyFor, type Openers } from './reply';
import { FeedActions } from './FeedActions';
import { keepRowFocus } from './rowFocus';
import { ListMotion } from '../ui/ListMotion';

// One person's row of Waiting on you or Waiting on others: who, what, when it is due and how long it has waited.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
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
  const source = baseSource(item.source);
  if (source === LOCAL_SOURCE) return <FileText size={size} aria-hidden="true" />;
  if (source === 'gmail') return <Mail size={size} aria-hidden="true" />;
  if (source === 'slack') return item.where === 'DM' ? <AtSign size={size} aria-hidden="true" /> : <Hash size={size} aria-hidden="true" />;
  return <MessageSquare size={size} aria-hidden="true" />;
}

/** A feed item's buttons, wired to the feed. */
export function ItemActions({ item, today, open }: { item: FeedItem; today: string; open: Openers }): ReactElement {
  const feed = useFeedStoreApi();
  return (
    <FeedActions
      item={item}
      today={today}
      onToday={() => void keepRowFocus(() => feed.getState().toDaily(item.id))}
      onSchedule={(date) => void keepRowFocus(() => feed.getState().toTask(item.id, date))}
      onDone={() => void keepRowFocus(() => feed.getState().dismiss(item.id))}
      onSnooze={() => void keepRowFocus(() => feed.getState().snooze(item.id))}
      onReply={replyFor(item, open)}
      onMute={(scope) => void keepRowFocus(() => feed.getState().mute(item.id, scope))}
    />
  );
}

export function WaitTime({ ms }: { ms: number | null }): ReactElement {
  if (ms === null) return <span />;
  const [short, spoken] = waitTime(ms);
  return <span className={ms >= DAY ? 'home-wait home-wait--long' : 'home-wait'} aria-label={`waiting ${spoken}`}>{short}</span>;
}

/** When a promise is due: the app's one due chip. */
function Due({ item, today }: { item: FeedItem; today: string }): ReactElement | null {
  return item.due ? <><span className="home-sr">due </span><DueBadge due={item.due} today={today} /></> : null;
}

/**
 * An ask's thread, shown when its person is opened (LifeOS history, B + C): a short timeline —
 * how and when it was asked, with the quote; then the latest message, when there was one.
 */
function Details({ item, items, now }: { item: FeedItem; items: FeedItem[]; now: Date }): ReactElement {
  const ask = isThread(item.data) ? item.data : null;
  const source = sourceLabel(item.source);
  // Which mailbox or workspace: with two of a kind, the source's name alone does not say. The AI may have said; else whose account read it.
  const account = useFeedSelector((s) => s.syncs.find((y) => y.source === item.source)?.account
    ?? (s.accounts.length > 1 && item.source !== LOCAL_SOURCE ? (s.accounts.find((a) => a.id === accountOf(item.source))?.email ?? null) : null));
  const ago = (iso: string) => `${waitTime(now.getTime() - Date.parse(iso))[1]} ago`;
  const asked = ask?.askedAt ?? null;
  // Later activity in the thread, when the AI said and it is at least an hour after the ask.
  const latest = asked && Date.parse(item.lastActivityAt) - Date.parse(asked) >= HOUR ? item.lastActivityAt : null;
  const how = [
    item.where && item.where !== source ? `${source} · ${item.where}` : source,
    account,
    ask?.whoOrg,
    askProject(item, items)?.name,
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

/**
 * The end of a row: when it is due and how long it has waited; the buttons take the same place while the pointer or the
 * keyboard is on the row. Where it came from is the small icon on the avatar.
 */
function RowEnd({ item, waitingMs, urgent, today, open }: { item: FeedItem; waitingMs: number | null; urgent: boolean; today: string; open: Openers }): ReactElement {
  return (
    <div className="home-end">
      <span className="home-end__facts">
        {urgent ? <span className="home-urgent">Urgent</span> : null}
        <Due item={item} today={today} />
        <WaitTime ms={waitingMs} />
      </span>
      <ItemActions item={item} today={today} open={open} />
    </div>
  );
}

export interface PersonProps {
  /** The list it is in: one person can be in both. */
  list: 'you' | 'others';
  row: PersonRow; items: FeedItem[]; today: string; now: Date; open: Openers;
}

/**
 * One line per person: who, how many more asks, what they ask, where and since when; actions on hover. A click opens
 * the details.
 */
export function Person({ list, row, items, today, now, open: openers }: PersonProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [first, ...rest] = row.asks;
  return (
    <li className="home-person" data-move={`${list}-${row.key}`}>
      <ListMotion order={String(open)} />
      <div className="home-person__line">
        <span className="home-av" aria-hidden="true" data-tooltip={sourceLabel(first.source)}>
          {initials(row.who)}
          <span className="home-av__src"><SourceIcon item={first} size={9} /></span>
        </span>
        <button type="button" className={open ? 'home-person__main' : 'home-person__main home-trunc'} aria-expanded={open} data-home-row="" data-ask={first.id} onClick={() => setOpen((o) => !o)}>
          <span className="home-person__who">{row.who}</span><span className="home-sr"> via {sourceLabel(first.source)}</span>
          {rest.length > 0 ? <><span className="home-plus" aria-hidden="true">+{rest.length}</span><span className="home-sr"> and {rest.length} more</span></> : null}{' '}
          <span className="home-ask">{first.title}</span>
        </button>
        <RowEnd item={first} waitingMs={row.waitingMs} urgent={row.urgent} today={today} open={openers} />
      </div>
      {open ? (
        <>
          <Details item={first} items={items} now={now} />
          {rest.length > 0 ? (
            <ul className="home-person__more">
              {rest.map((a) => {
                const at = isThread(a.data) ? a.data.askedAt : null;
                return (
                  <li key={a.id}>
                    <div className="home-person__line home-person__line--sub">
                      <span />
                      <p className="home-person__text home-trunc"><span className="home-ask">{a.title}</span></p>
                      <RowEnd item={a} waitingMs={at ? now.getTime() - Date.parse(at) : null} urgent={false} today={today} open={openers} />
                    </div>
                    <Details item={a} items={items} now={now} />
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
