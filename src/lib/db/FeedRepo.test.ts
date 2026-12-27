import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createFeedRepo, pruneClosedFeedItems } from './FeedRepo';
import type { FeedItemInput } from '../feed/types';

function input(externalId: string, extra: Partial<FeedItemInput> = {}): FeedItemInput {
  return {
    externalId, title: `t-${externalId}`, who: 'Marco', where: '#oem', url: 'https://slack.com/x', urgency: 'now', rank: 1,
    occurredAt: '2026-10-18T08:00:00.000Z', lastActivityAt: '2026-10-18T08:00:00.000Z', due: '2026-10-20',
    data: { kind: 'ask', whoOrg: null, related: [], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null }, ...extra,
  };
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  return createFeedRepo(db);
}

async function setupWithDb() {
  const db = createTestClient();
  await runMigrations(db);
  return { db, repo: createFeedRepo(db) };
}

describe('pruneClosedFeedItems', () => {
  it('at start, drops closed rows over 30 days old of sources that stopped syncing, nothing else', async () => {
    const { db, repo } = await setupWithDb();
    const old = '2026-09-01T08:00:00.000Z';
    await repo.applySnapshot('slack', [input('a'), input('b'), input('c')], null, old);
    await repo.applySnapshot('gmail', [input('m')], null, old);
    const ids = new Map((await repo.all()).map((i) => [`${i.source}:${i.externalId}`, i.id]));
    await repo.close(ids.get('slack:a')!, 'dismissed', null, old);
    await repo.close(ids.get('slack:b')!, 'dismissed', null, '2026-10-01T08:00:00.000Z');
    await repo.close(ids.get('gmail:m')!, 'converted', 'x', old);
    await repo.applySnapshot('gmail', [input('m', { lastActivityAt: null })], null, '2026-10-17T08:00:00.000Z'); // gmail still syncs

    await pruneClosedFeedItems(db, new Date('2026-10-18T09:00:00.000Z'));

    // slack:a closed long ago and slack went quiet; slack:b closed recently; slack:c open; gmail:m its source still syncs.
    expect((await repo.all()).map((i) => `${i.source}:${i.externalId}`).sort()).toEqual(['gmail:m', 'slack:b', 'slack:c']);
  });
});

describe('FeedRepo', () => {
  it('applySnapshot round-trips items and records the sync', async () => {
    const repo = await setup();
    const res = await repo.applySnapshot('slack', [input('a'), input('b')], 'Claude Code', '2026-10-18T09:00:00.000Z', undefined, 'Harbor');
    expect(res).toEqual({ upserted: 2, removed: 0 });
    const all = await repo.all();
    expect(all.map((i) => i.externalId).sort()).toEqual(['a', 'b']);
    expect(all[0]).toMatchObject({ source: 'slack', who: 'Marco', where: '#oem', url: 'https://slack.com/x', urgency: 'now', rank: 1, due: '2026-10-20', status: 'open' });
    expect(await repo.syncs()).toEqual([{ source: 'slack', lastSyncedAt: '2026-10-18T09:00:00.000Z', clientName: 'Claude Code', account: 'Harbor' }]);
  });

  it('removes open items missing from the next snapshot', async () => {
    const repo = await setup();
    await repo.applySnapshot('slack', [input('a'), input('b')], null);
    expect(await repo.applySnapshot('slack', [input('a')], null)).toEqual({ upserted: 1, removed: 1 });
    expect((await repo.all()).map((i) => i.externalId)).toEqual(['a']);
  });

  it('keeps ids across identical snapshots', async () => {
    const repo = await setup();
    await repo.applySnapshot('slack', [input('a')], null);
    const first = (await repo.all())[0].id;
    await repo.applySnapshot('slack', [input('a')], null);
    expect((await repo.all())[0].id).toBe(first);
  });

  it('close(dismissed) sets status and closedAt', async () => {
    const repo = await setup();
    await repo.applySnapshot('slack', [input('a')], null);
    const id = (await repo.all())[0].id;
    await repo.close(id, 'dismissed', null, '2026-10-18T10:00:00.000Z');
    expect((await repo.all())[0]).toMatchObject({ status: 'dismissed', closedAt: '2026-10-18T10:00:00.000Z', convertedRef: null });
  });

  it('mutes are listed newest first and removed by id', async () => {
    const repo = await setup();
    const base = { scope: 'similar' as const, who: 'Marco', source: 'slack', title: 'Join the lunch poll' };
    await repo.addMute({ ...base, id: 'm1', createdAt: '2026-10-18T08:00:00.000Z' });
    await repo.addMute({ ...base, id: 'm2', scope: 'person', createdAt: '2026-10-18T09:00:00.000Z' });
    expect((await repo.mutes()).map((m) => [m.id, m.scope])).toEqual([['m2', 'person'], ['m1', 'similar']]);
    await repo.removeMute('m2');
    expect((await repo.mutes()).map((m) => m.id)).toEqual(['m1']);
  });

  it('snooze keeps the item open with its wake time, across a refresh that still lists it; null takes it back', async () => {
    const repo = await setup();
    await repo.applySnapshot('slack', [input('a')], null);
    const id = (await repo.all())[0].id;
    const until = '2026-10-19T06:00:00.000Z';
    await repo.snooze(id, until, '2026-10-18T10:00:00.000Z');
    expect((await repo.all())[0]).toMatchObject({ status: 'open', snoozedUntil: until, updatedAt: '2026-10-18T10:00:00.000Z' });
    await repo.applySnapshot('slack', [input('a', { title: 'changed' })], null);
    expect((await repo.all())[0]).toMatchObject({ title: 'changed', snoozedUntil: until });
    await repo.snooze(id, null);
    expect((await repo.all())[0].snoozedUntil).toBeNull();
  });

  it('close(converted) stores the reference', async () => {
    const repo = await setup();
    await repo.applySnapshot('slack', [input('a')], null);
    const id = (await repo.all())[0].id;
    await repo.close(id, 'converted', 'task-1');
    expect((await repo.all())[0]).toMatchObject({ status: 'converted', convertedRef: 'task-1' });
  });

  it('round-trips kind data through the JSON column', async () => {
    const repo = await setup();
    const data = { kind: 'task' as const, key: 'APP-2510', status: 'in progress', reason: 'mentioned' as const, projectId: 'orion-pro', projectName: 'Orion Pro' };
    await repo.applySnapshot('clickup', [input('t', { data })], null);
    expect((await repo.all())[0].data).toEqual(data);
  });

  it('reads an ask stored before excerpts and projects existed', async () => {
    const { db, repo } = await setupWithDb();
    await repo.applySnapshot('slack', [input('a')], null);
    await db.execute(`UPDATE feed_items SET data = '{"kind":"ask","whoOrg":"Northwind","related":["APP-1"],"askedAt":null}'`);
    expect((await repo.all())[0].data).toEqual({ kind: 'ask', whoOrg: 'Northwind', related: ['APP-1'], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null });
  });
});
