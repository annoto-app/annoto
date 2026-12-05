import { isThread, type FeedItem, type FeedUrgency, type ThreadKind } from '../feed/types';
import { sourceLabel } from '../feed/syncLabel';
import { isSnoozed } from '../feed/snooze';
import { isoDayOf } from '../date/day';

export interface PersonRow {
  key: string;
  who: string;
  whoOrg: string | null;
  /** Ordered: the first is the one the row shows. */
  asks: FeedItem[];
  /** How long the first ask has been waiting; null when the AI didn't say when it was asked. */
  waitingMs: number | null;
  urgent: boolean;
}

/** Avatar initials: the first letters of the first two words that start with a letter. */
export function initials(name: string): string {
  return name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
}

const URGENCY_ORDER: Record<FeedUrgency, number> = { now: 0, today: 1, later: 2 };

const askedAt = (i: FeedItem) => (isThread(i.data) ? i.data.askedAt : null);

/** An ask due today or before is for today at least, whatever it was when it came. */
const urgencyOn = (i: FeedItem, today: string): FeedUrgency => (i.urgency === 'later' && i.due !== null && i.due <= today ? 'today' : i.urgency);

/** Urgency first, then the longest waiting; unknown ask times last. */
function byUrgencyThenWaiting(today: string): (a: FeedItem, b: FeedItem) => number {
  return (a, b) => URGENCY_ORDER[urgencyOn(a, today)] - URGENCY_ORDER[urgencyOn(b, today)] || (askedAt(a) ?? '9999').localeCompare(askedAt(b) ?? '9999');
}

/**
 * "Waiting on you" (LifeOS spec §4.3): open asks, one row per person. A snoozed ask waits out of sight.
 * With `kind` "owed", "Waiting on others": what people owe the person, in the same rows.
 */
export function waitingRows(feed: FeedItem[], now: Date, kind: ThreadKind = 'ask'): PersonRow[] {
  const order = byUrgencyThenWaiting(isoDayOf(now));
  const groups = new Map<string, FeedItem[]>();
  for (const item of feed) {
    if (item.status !== 'open' || item.data.kind !== kind || isSnoozed(item, now)) continue;
    // A legacy ask without who stays on its own row rather than merging strangers.
    const key = item.who ? `who:${item.who.trim().replace(/\s+/g, ' ').toLowerCase()}` : `item:${item.id}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const rows = [...groups].map(([key, items]): PersonRow => {
    const asks = [...items].sort(order);
    const first = asks[0];
    const at = askedAt(first);
    return {
      key,
      who: items[0].who?.trim().replace(/\s+/g, ' ') ?? sourceLabel(first.source),
      whoOrg: asks.map((a) => (isThread(a.data) ? a.data.whoOrg : null)).find((o) => o !== null) ?? null,
      asks,
      waitingMs: at ? now.getTime() - Date.parse(at) : null,
      urgent: asks.some((a) => a.urgency === 'now'),
    };
  });
  return rows.sort((a, b) => order(a.asks[0], b.asks[0]));
}
