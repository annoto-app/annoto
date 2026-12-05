import type { ReactElement } from 'react';
import { useStore } from 'zustand';
import { useOptionalFeedStore } from '../../stores/FeedContext';
import type { FeedStore } from '../../stores/useFeedStore';
import type { FeedItem } from '../../lib/feed/types';
import { noteOf } from '../../lib/home/promises';
import { hasPromises, weekPromises } from '../../lib/review/promises';
import { isoDayOf, shortDate } from '../../lib/date/day';
import { openExternal } from '../../lib/openExternal';
import { DueBadge } from '../ui/DueBadge';
import { WaitTime } from '../home/PersonRow';

const weekday = (iso: string): string => shortDate(isoDayOf(new Date(iso))).split(',')[0];

interface Props {
  start: string;
  today: string;
  now: Date;
  openObject(id: string): void;
}

/** One promise: who and what, opening the note it was found in (or its thread); `meta` at the row's end. */
function Row({ item, meta, openObject }: { item: FeedItem; meta: ReactElement | string | null; openObject(id: string): void }): ReactElement {
  const noteId = noteOf(item);
  const go = noteId ? () => openObject(noteId) : item.url ? () => openExternal(item.url!) : null;
  const text = <><span className="home-person__who">{item.who}</span> {item.title}</>;
  const hint = noteId ? 'Open the note it was found in' : 'Open the thread';
  return (
    <li className="review-note">
      {go
        ? <button type="button" className="review-meeting__title home-trunc" data-tooltip={hint} aria-description={hint} onClick={go}>{text}</button>
        : <span className="home-trunc">{text}</span>}
      {meta ? <span className="review-note__meta">{meta}</span> : null}
    </li>
  );
}

function Group({ label, items, render }: { label: string; items: FeedItem[]; render(item: FeedItem): ReactElement }): ReactElement | null {
  if (items.length === 0) return null;
  return (
    <div className="day-railsec review-group" role="group" aria-label={label}>
      <div className="day-railsec__h"><span className="day-railsec__lbl">{label}</span><span className="day-railsec__n">{items.length}</span></div>
      <ul className="review-list">{items.map(render)}</ul>
    </div>
  );
}

function Promises({ feed, start, today, now, openObject }: Props & { feed: FeedStore }): ReactElement | null {
  const items = useStore(feed, (s) => s.items);
  const closed = useStore(feed, (s) => s.closed);
  const week = weekPromises(items, closed, start);
  if (!hasPromises(week)) return null;
  const count = week.open.length + week.kept.length + week.owed.length;
  return (
    <section className="review-sec" aria-labelledby="review-promises">
      <h2 className="home-sec__title review-sec__h" id="review-promises">Promises<span className="home-sec__count">{count}</span></h2>
      <Group label="Still yours to keep" items={week.open} render={(i) => (
        <Row key={i.id} item={i} openObject={openObject} meta={i.due ? <DueBadge due={i.due} today={today} /> : null} />
      )} />
      <Group label="Kept" items={week.kept} render={(i) => (
        <Row key={i.id} item={i} openObject={openObject} meta={`${i.status === 'converted' ? 'to-do' : 'done'} ${weekday(i.closedAt!)}`} />
      )} />
      <Group label="Owed to you" items={week.owed} render={(i) => (
        <Row key={i.id} item={i} openObject={openObject} meta={<WaitTime ms={now.getTime() - Date.parse(i.occurredAt)} />} />
      )} />
    </section>
  );
}

/**
 * The week's promises (docs/weekly-review.md#promises): yours still open, the ones you kept in the week, and what
 * others still owe you. Shown only when there is one; absent without the Home's feed.
 */
export function WeekPromises(props: Props): ReactElement | null {
  const feed = useOptionalFeedStore();
  return feed ? <Promises feed={feed} {...props} /> : null;
}
