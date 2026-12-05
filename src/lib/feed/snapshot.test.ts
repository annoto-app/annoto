import { describe, it, expect } from 'vitest';
import { planSnapshot } from './snapshot';
import type { FeedItem, FeedItemInput } from './types';

const NOW = '2026-10-18T09:00:00.000Z';

function input(externalId: string, extra: Partial<FeedItemInput> = {}): FeedItemInput {
  return {
    externalId, title: `t-${externalId}`, who: null, where: null, url: null, urgency: 'today', rank: 0,
    occurredAt: '2026-10-18T08:00:00.000Z', lastActivityAt: '2026-10-18T08:00:00.000Z', due: null,
    data: { kind: 'ask', whoOrg: null, related: [], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null }, ...extra,
  };
}

function stored(externalId: string, extra: Partial<FeedItem> = {}): FeedItem {
  return {
    ...input(externalId), lastActivityAt: '2026-10-18T08:00:00.000Z', id: `id-${externalId}`, source: 'slack', status: 'open', convertedRef: null,
    closedAt: null, snoozedUntil: null, updatedAt: '2026-10-18T08:00:00.000Z', ...extra,
  };
}

let n = 0;
const makeId = () => `new-${++n}`;

describe('planSnapshot', () => {
  it('inserts new items as open with a fresh id', () => {
    n = 0;
    const plan = planSnapshot([], [input('a')], 'slack', NOW, makeId);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.upsert).toEqual([{ ...input('a'), id: 'new-1', source: 'slack', status: 'open', convertedRef: null, closedAt: null, snoozedUntil: null, updatedAt: NOW }]);
  });

  it('keeps the link it had when a refresh sends the item without one', () => {
    const link = 'https://acme.slack.com/archives/C1/p1';
    const plan = planSnapshot([stored('a', { url: link })], [input('a', { title: 'changed' })], 'slack', NOW, makeId);
    expect(plan.upsert[0]).toMatchObject({ title: 'changed', url: link });
  });

  it('updates an open item in place, keeping its id', () => {
    const plan = planSnapshot([stored('a')], [input('a', { title: 'changed' })], 'slack', NOW, makeId);
    expect(plan.upsert).toHaveLength(1);
    expect(plan.upsert[0]).toMatchObject({ id: 'id-a', title: 'changed', status: 'open', updatedAt: NOW });
  });

  it('keeps a snoozed item snoozed while a refresh still lists it, with its new content', () => {
    const until = '2026-10-19T06:00:00.000Z';
    const plan = planSnapshot([stored('a', { snoozedUntil: until })], [input('a', { title: 'changed' })], 'slack', NOW, makeId);
    expect(plan.upsert[0]).toMatchObject({ id: 'id-a', title: 'changed', status: 'open', snoozedUntil: until });
  });

  it('wakes a snoozed item when its thread has newer activity', () => {
    const plan = planSnapshot(
      [stored('a', { snoozedUntil: '2026-10-19T06:00:00.000Z' })],
      [input('a', { lastActivityAt: '2026-10-18T08:30:00.000Z' })],
      'slack', NOW, makeId,
    );
    expect(plan.upsert[0].snoozedUntil).toBeNull();
  });

  it('keeps it snoozed when the activity time is unknown', () => {
    const until = '2026-10-19T06:00:00.000Z';
    const plan = planSnapshot([stored('a', { snoozedUntil: until })], [input('a', { lastActivityAt: null })], 'slack', NOW, makeId);
    expect(plan.upsert[0].snoozedUntil).toBe(until);
  });

  it('deletes a snoozed item the snapshot no longer lists (the ask was resolved)', () => {
    const plan = planSnapshot([stored('a', { snoozedUntil: '2026-10-19T06:00:00.000Z' })], [], 'slack', NOW, makeId);
    expect(plan.deleteIds).toEqual(['id-a']);
  });

  it('deletes open items of the source missing from the snapshot', () => {
    const plan = planSnapshot([stored('a'), stored('b')], [input('a')], 'slack', NOW, makeId);
    expect(plan.deleteIds).toEqual(['id-b']);
  });

  it('leaves dismissed/converted items untouched when activity is not newer than closedAt', () => {
    const existing = [
      stored('a', { status: 'dismissed', closedAt: '2026-10-18T08:30:00.000Z' }),
      stored('b', { status: 'converted', closedAt: '2026-10-18T08:30:00.000Z', convertedRef: 't1' }),
    ];
    const plan = planSnapshot(existing, [input('a'), input('b', { lastActivityAt: '2026-10-18T08:30:00.000Z' })], 'slack', NOW, makeId);
    expect(plan).toEqual({ upsert: [], deleteIds: [] });
  });

  it('keeps closed items absent from the snapshot', () => {
    const plan = planSnapshot([stored('a', { status: 'dismissed', closedAt: NOW })], [], 'slack', NOW, makeId);
    expect(plan).toEqual({ upsert: [], deleteIds: [] });
  });

  it('deletes closed items closed over 30 days ago that the snapshot no longer lists', () => {
    const old = '2026-09-17T08:00:00.000Z'; // 31 days before NOW
    const existing = [
      stored('gone', { status: 'dismissed', closedAt: old }),
      stored('listed', { status: 'converted', closedAt: old }),
      stored('recent', { status: 'dismissed', closedAt: '2026-09-20T08:00:00.000Z' }),
    ];
    const plan = planSnapshot(existing, [input('listed', { lastActivityAt: null })], 'slack', NOW, makeId);
    // "listed" stays closed: the AI still sends it, so dropping it would bring the ask back.
    expect(plan).toEqual({ upsert: [], deleteIds: ['id-gone'] });
  });

  it('reopens a dismissed item when lastActivityAt > closedAt, clearing closedAt and convertedRef', () => {
    const existing = [stored('a', { status: 'converted', closedAt: '2026-10-18T08:30:00.000Z', convertedRef: 't1' })];
    const plan = planSnapshot(existing, [input('a', { title: 'new ask', lastActivityAt: '2026-10-18T08:45:00.000Z' })], 'slack', NOW, makeId);
    expect(plan.upsert).toEqual([expect.objectContaining({ id: 'id-a', title: 'new ask', status: 'open', closedAt: null, convertedRef: null })]);
  });

  it('dedupes incoming by externalId, last wins', () => {
    n = 0;
    const plan = planSnapshot([], [input('a', { title: 'first' }), input('a', { title: 'second' })], 'slack', NOW, makeId);
    expect(plan.upsert).toHaveLength(1);
    expect(plan.upsert[0].title).toBe('second');
  });

  it('never touches items of other sources', () => {
    const plan = planSnapshot([stored('a', { source: 'gmail' })], [], 'slack', NOW, makeId);
    expect(plan).toEqual({ upsert: [], deleteIds: [] });
  });

  it('does not reopen a closed item when the activity time is unknown', () => {
    const existing = [stored('a', { status: 'dismissed', closedAt: '2026-10-18T08:30:00.000Z' })];
    const plan = planSnapshot(existing, [input('a', { lastActivityAt: null })], 'slack', NOW, makeId);
    expect(plan).toEqual({ upsert: [], deleteIds: [] });
  });

  it('compares instants, not strings, when deciding to reopen', () => {
    // 10:15+02:00 is 08:15Z — before the 09:00Z dismissal, although it sorts after it as text.
    const existing = [stored('a', { status: 'dismissed', closedAt: '2026-10-18T09:00:00.000Z' })];
    const plan = planSnapshot(existing, [input('a', { lastActivityAt: '2026-10-18T10:15:00+02:00' })], 'slack', NOW, makeId);
    expect(plan).toEqual({ upsert: [], deleteIds: [] });
  });

  it('stores occurredAt as the activity time when none was given', () => {
    n = 0;
    const plan = planSnapshot([], [input('a', { lastActivityAt: null })], 'slack', NOW, makeId);
    expect(plan.upsert[0].lastActivityAt).toBe('2026-10-18T08:00:00.000Z');
  });

  it('updates kind and data on a closed row without reopening it', () => {
    const closed = stored('a', { status: 'converted', closedAt: '2026-10-18T08:30:00.000Z', convertedRef: 'task-1' });
    const task = { kind: 'task' as const, key: 'APP-1', status: 'in progress', reason: 'updated' as const, projectId: null, projectName: null };
    const plan = planSnapshot([closed], [input('a', { lastActivityAt: null, data: task })], 'slack', NOW, makeId);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.upsert).toEqual([expect.objectContaining({ id: 'id-a', status: 'converted', closedAt: '2026-10-18T08:30:00.000Z', convertedRef: 'task-1', data: task })]);
  });

  it('keeps open items whose update was refused', () => {
    const plan = planSnapshot([stored('a'), stored('b')], [], 'slack', NOW, makeId, new Set(['a']));
    expect(plan.deleteIds).toEqual(['id-b']);
  });
});
