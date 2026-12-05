import { describe, it, expect } from 'vitest';
import { sortFeed } from './sort';
import type { FeedItem } from './types';

function item(id: string, extra: Partial<FeedItem>): FeedItem {
  return {
    id, source: 'slack', externalId: id, title: id, who: null, where: null, url: null, urgency: 'today', rank: 0,
    occurredAt: '2026-10-18T08:00:00.000Z', lastActivityAt: '2026-10-18T08:00:00.000Z', due: null, status: 'open',
    convertedRef: null, closedAt: null, snoozedUntil: null, updatedAt: '2026-10-18T08:00:00.000Z',
    data: { kind: 'ask', whoOrg: null, related: [], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null }, ...extra,
  };
}

describe('sortFeed', () => {
  it('keeps open items only, orders by urgency, then rank, then newest first', () => {
    const out = sortFeed([
      item('later', { urgency: 'later' }),
      item('today-r2', { rank: 2 }),
      item('closed', { urgency: 'now', status: 'dismissed' }),
      item('today-r1-old', { rank: 1, occurredAt: '2026-10-17T08:00:00.000Z' }),
      item('today-r1-new', { rank: 1, occurredAt: '2026-10-18T09:00:00.000Z' }),
      item('now', { urgency: 'now', rank: 9 }),
    ]);
    expect(out.map((i) => i.id)).toEqual(['now', 'today-r1-new', 'today-r1-old', 'today-r2', 'later']);
  });
});
