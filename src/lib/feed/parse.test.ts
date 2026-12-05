import { describe, it, expect } from 'vitest';
import { parseFeedItems } from './parse';
import type { ThreadData } from './types';

const NOW = '2026-10-18T09:00:00.000Z';
const ok = (extra: Record<string, unknown> = {}) => ({ external_id: 'e1', title: 'Check the OEM build', ...extra });

describe('parseFeedItems', () => {
  it('rejects items without external_id or title, accepts the rest', () => {
    const r = parseFeedItems([{ title: 'x' }, { external_id: 'a' }, { external_id: 'b', title: 'Ok' }], NOW);
    expect(r.items.map((i) => i.externalId)).toEqual(['b']);
    expect(r.rejected).toEqual([
      { index: 0, reason: expect.stringMatching(/external_id/) },
      { index: 1, reason: expect.stringMatching(/title/) },
    ]);
  });

  it('keeps only https urls', () => {
    const r = parseFeedItems([
      ok({ external_id: 'a', url: 'javascript:alert(1)' }),
      ok({ external_id: 'b', url: 'http://x.com' }),
      ok({ external_id: 'c', url: 'https://slack.com/x' }),
      ok({ external_id: 'd', url: 'not a url' }),
    ], NOW);
    expect(r.items.map((i) => i.url)).toEqual([null, null, 'https://slack.com/x', null]);
  });

  it('truncates title to 140 chars with an ellipsis', () => {
    const [item] = parseFeedItems([ok({ title: 'a'.repeat(300) })], NOW).items;
    expect(item.title).toHaveLength(140);
    expect(item.title.endsWith('…')).toBe(true);
  });

  it('trims and truncates who/where to 80 chars, empty becomes null', () => {
    const [item] = parseFeedItems([ok({ who: `  ${'w'.repeat(100)} `, where: '   ' })], NOW).items;
    expect(item.who).toHaveLength(80);
    expect(item.where).toBeNull();
  });

  it('coerces bad urgency to today, bad rank to the item index, bad occurred_at to now, missing last_activity_at to occurred_at, non-YYYY-MM-DD due to null', () => {
    const r = parseFeedItems([
      ok({ external_id: 'a', urgency: 'now', rank: 3, occurred_at: '2026-10-17T08:00:00.000Z', due: '2026-10-20' }),
      ok({ external_id: 'b', urgency: 'asap', rank: 'x', occurred_at: 'yesterday', due: 'Friday' }),
    ], NOW);
    expect(r.items[0]).toMatchObject({ urgency: 'now', rank: 3, occurredAt: '2026-10-17T08:00:00.000Z', lastActivityAt: null, due: '2026-10-20' });
    expect(r.items[1]).toMatchObject({ urgency: 'today', rank: 1, occurredAt: NOW, lastActivityAt: null, due: null });
  });

  it('keeps an explicit last_activity_at', () => {
    const [item] = parseFeedItems([ok({ occurred_at: '2026-10-17T08:00:00.000Z', last_activity_at: '2026-10-18T07:00:00.000Z' })], NOW).items;
    expect(item.lastActivityAt).toBe('2026-10-18T07:00:00.000Z');
  });

  it('caps a snapshot at 100 items and rejects the overflow', () => {
    const raw = Array.from({ length: 102 }, (_, i) => ok({ external_id: `e${i}` }));
    const r = parseFeedItems(raw, NOW);
    expect(r.items).toHaveLength(100);
    expect(r.rejected.map((x) => x.index)).toEqual([100, 101]);
  });

  it('rejects a non-array payload with one rejection at index -1', () => {
    expect(parseFeedItems({ items: [] }, NOW)).toEqual({ items: [], rejected: [{ index: -1, reason: expect.any(String) }], keepIds: [] });
  });

  it('normalises timestamps with offsets to UTC instants', () => {
    const [item] = parseFeedItems([ok({ occurred_at: '2026-10-18T10:15:00+02:00', last_activity_at: '2026-10-18T11:00:00+02:00' })], NOW).items;
    expect(item.occurredAt).toBe('2026-10-18T08:15:00.000Z');
    expect(item.lastActivityAt).toBe('2026-10-18T09:00:00.000Z');
  });

  it('reports the ids of refused items that had one, so their rows are not treated as resolved', () => {
    const r = parseFeedItems([ok({ external_id: 'a', title: '' }), { title: 'no id' }, ...Array.from({ length: 101 }, (_, i) => ok({ external_id: `e${i}` }))], NOW);
    expect(r.keepIds).toEqual(['a', 'e98', 'e99', 'e100']);
  });
});

describe('parseFeedItems kinds', () => {
  it('parses an explicit ask with who, org, related and ask time', () => {
    const [item] = parseFeedItems([{
      kind: 'ask', external_id: 't1', who: 'Jordan Blake', who_org: 'Northwind', ask: 'Fix ticket #1426 status',
      related: ['APP-1', 'APP-2', 'APP-3', 'APP-4'], occurred_at: '2026-10-18T08:00:00+02:00',
    }], NOW).items;
    expect(item.title).toBe('Fix ticket #1426 status');
    expect(item.data).toEqual({ kind: 'ask', whoOrg: 'Northwind', related: ['APP-1', 'APP-2', 'APP-3'], askedAt: '2026-10-18T06:00:00.000Z', excerpt: null, projectId: null, projectName: null, noteId: null });
  });

  it('refuses an explicit ask without who', () => {
    const r = parseFeedItems([{ kind: 'ask', external_id: 't1', ask: 'Reply please' }], NOW);
    expect(r.items).toEqual([]);
    expect(r.rejected).toEqual([{ index: 0, reason: expect.stringMatching(/who/) }]);
  });

  it('clips an ask to 120 characters', () => {
    const [item] = parseFeedItems([{ kind: 'ask', external_id: 't1', who: 'Sam', ask: 'a'.repeat(200) }], NOW).items;
    expect(item.title).toHaveLength(120);
    expect(item.title.endsWith('…')).toBe(true);
  });

  it('treats an item without kind as an ask, who optional, no ask time when occurred_at is missing', () => {
    const [item] = parseFeedItems([{ external_id: 'x', title: 'Old' }], NOW).items;
    expect(item.data).toEqual({ kind: 'ask', whoOrg: null, related: [], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null });
    expect(item.occurredAt).toBe(NOW);
  });

  it('owed: who owes what, with the same thread fields as an ask; who and title are required', () => {
    const { items, rejected } = parseFeedItems([
      { kind: 'owed', external_id: 'o1', who: 'Noor', title: 'Send the venue quote', where: 'Email', occurred_at: '2026-10-15T08:00:00Z', excerpt: 'I will send it Monday.' },
      { kind: 'owed', external_id: 'o2', title: 'Nobody' },
      { kind: 'owed', external_id: 'o3', who: 'Noor' },
    ], NOW);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Send the venue quote', who: 'Noor', data: { kind: 'owed', askedAt: '2026-10-15T08:00:00.000Z', excerpt: 'I will send it Monday.', noteId: null } });
    expect(rejected).toEqual([{ index: 1, reason: 'who is required for owed' }, { index: 2, reason: 'title is required' }]);
  });

  it('an ask carries a verbatim excerpt (≤ 280 chars) and the project it is about', () => {
    const [item] = parseFeedItems([{
      kind: 'ask', external_id: 't1', who: 'Tom', ask: 'Confirm the knob', excerpt: `  ${'x'.repeat(400)} `, project_id: 'orion-pro', project_name: 'Orion Pro',
    }], NOW).items;
    const data = item.data as ThreadData;
    expect(data.excerpt).toHaveLength(280);
    expect(data.excerpt!.endsWith('…')).toBe(true);
    expect(data).toMatchObject({ projectId: 'orion-pro', projectName: 'Orion Pro' });
  });

  it('refuses an unknown kind', () => {
    const r = parseFeedItems([{ kind: 'note', external_id: 'x', title: 'Old' }], NOW);
    expect(r.rejected).toEqual([{ index: 0, reason: 'kind must be ask, owed, task or project' }]);
  });

  it('parses a ClickUp task; an unknown reason becomes null', () => {
    const [task, odd] = parseFeedItems([
      { kind: 'task', external_id: '86x', key: 'APP-2510', title: 'Pricing page', status: 'in progress', reason: 'updated', due: '2026-10-19', project_id: 'orion-pro', project_name: 'Orion Pro' },
      { kind: 'task', external_id: '86y', title: 'Other', reason: 'vibes' },
    ], NOW).items;
    expect(task.due).toBe('2026-10-19');
    expect(task.data).toEqual({ kind: 'task', key: 'APP-2510', status: 'in progress', reason: 'updated', projectId: 'orion-pro', projectName: 'Orion Pro' });
    expect(odd.data).toMatchObject({ kind: 'task', reason: null, key: null });
  });

  it('parses a ClickUp project; name is its title; bad counts become 0', () => {
    const [p, bad] = parseFeedItems([
      { kind: 'project', external_id: 'orion-pro', name: 'Orion Pro', open_count: 4, overdue_count: 2, next_due: '2026-10-21' },
      { kind: 'project', external_id: 'nova', name: 'Nova', open_count: -1, overdue_count: 1.5 },
    ], NOW).items;
    expect(p.title).toBe('Orion Pro');
    expect(p.data).toEqual({ kind: 'project', openCount: 4, overdueCount: 2, nextDue: '2026-10-21', topTasks: [] });
    expect(bad.data).toEqual({ kind: 'project', openCount: 0, overdueCount: 0, nextDue: null, topTasks: [] });
  });

  it('refuses a task without title and a project without name', () => {
    const r = parseFeedItems([{ kind: 'task', external_id: 'a' }, { kind: 'project', external_id: 'b', title: 'x' }], NOW);
    expect(r.rejected.map((x) => x.index)).toEqual([0, 1]);
  });

  it('a project carries up to 5 top open tasks, https links only', () => {
    const top = Array.from({ length: 7 }, (_, i) => ({ key: `APP-${i}`, title: `Task ${i}`, status: 'blocked', due: '2026-09-30', url: i === 0 ? 'http://x' : `https://app.clickup.com/t/${i}` }));
    const [p] = parseFeedItems([{ kind: 'project', external_id: 'orion-pro', name: 'Orion Pro', top_tasks: [...top, { title: '' }] }], NOW).items;
    const data = p.data as Extract<typeof p.data, { kind: 'project' }>;
    expect(data.topTasks).toHaveLength(5);
    expect(data.topTasks[0]).toEqual({ key: 'APP-0', title: 'Task 0', status: 'blocked', due: '2026-09-30', url: null });
    expect(data.topTasks[1].url).toBe('https://app.clickup.com/t/1');
  });
});

