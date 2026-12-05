// The Weekly review's promises (docs/weekly-review.md#promises): what the person promised, as found in their notes
// (lib/home/promises), and what others owe them, from the Home's feed. Pure.
import type { FeedItem } from '../feed/types';
import { addDays, isoDayOf } from '../date/day';
import { LOCAL_SOURCE } from '../home/promises';

export interface WeekPromises {
  /** Promises of the person's, found by the week's end and still open, the soonest due first. */
  open: FeedItem[];
  /** Promises of the person's marked done or made a to-do in the week. */
  kept: FeedItem[];
  /** What others owe the person, asked for by the week's end and still open, the longest waiting first. */
  owed: FeedItem[];
}

const dayOf = (iso: string): string => isoDayOf(new Date(iso));
const isMine = (i: FeedItem): boolean => i.source === LOCAL_SOURCE && i.data.kind === 'ask';

export function weekPromises(open: FeedItem[], closed: FeedItem[], start: string): WeekPromises {
  const end = addDays(start, 6);
  const byEnd = (i: FeedItem) => dayOf(i.occurredAt) <= end;
  return {
    open: open.filter((i) => isMine(i) && byEnd(i))
      .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.occurredAt.localeCompare(b.occurredAt)),
    kept: closed.filter((i) => isMine(i) && i.closedAt !== null && dayOf(i.closedAt) >= start && dayOf(i.closedAt) <= end)
      .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? '')),
    owed: open.filter((i) => i.data.kind === 'owed' && byEnd(i)).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
  };
}

export const hasPromises = (p: WeekPromises): boolean => p.open.length + p.kept.length + p.owed.length > 0;
