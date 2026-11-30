import type { FeedItem, FeedUrgency } from './types';

const URGENCY_ORDER: Record<FeedUrgency, number> = { now: 0, today: 1, later: 2 };

/** Open items in display order: urgency, then the AI's rank, then newest first. */
export function sortFeed(items: FeedItem[]): FeedItem[] {
  return items
    .filter((i) => i.status === 'open')
    .sort((a, b) =>
      URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency]
      || a.rank - b.rank
      || b.occurredAt.localeCompare(a.occurredAt));
}
