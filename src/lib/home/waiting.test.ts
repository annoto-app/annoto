import { describe, it, expect } from 'vitest';
import { waitingRows } from './waiting';
import { NOW, askData, feed, projectData, taskData } from './fixtures';

const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600e3).toISOString();

describe('waitingRows', () => {
  it('groups asks by who ignoring case and spaces, keeping the first spelling', () => {
    const rows = waitingRows([
      feed('a', askData({ askedAt: hoursAgo(2) }), { who: 'Jordan Blake' }),
      feed('b', askData({ askedAt: hoursAgo(1) }), { who: 'jordan  blake ' }),
    ], NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0].who).toBe('Jordan Blake');
    expect(rows[0].asks.map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('orders by urgency, then longest waiting', () => {
    const rows = waitingRows([
      feed('later', askData({ askedAt: hoursAgo(72) }), { who: 'A', urgency: 'later' }),
      feed('now', askData({ askedAt: hoursAgo(1) }), { who: 'B', urgency: 'now' }),
      feed('today', askData({ askedAt: hoursAgo(48) }), { who: 'C', urgency: 'today' }),
    ], NOW);
    expect(rows.map((r) => r.asks[0].id)).toEqual(['now', 'today', 'later']);
  });

  it('an ask due today or before counts as for today; one due later keeps its urgency', () => {
    const rows = waitingRows([
      feed('later', askData({ askedAt: hoursAgo(72) }), { who: 'A', urgency: 'later', due: '2026-10-25' }),
      feed('today', askData({ askedAt: hoursAgo(48) }), { who: 'B', urgency: 'today' }),
      feed('due', askData({ askedAt: hoursAgo(1) }), { who: 'C', urgency: 'later', due: '2026-10-19' }),
      feed('late', askData({ askedAt: hoursAgo(2) }), { who: 'D', urgency: 'later', due: '2026-10-17' }),
    ], NOW);
    expect(rows.map((r) => r.asks[0].id)).toEqual(['today', 'late', 'due', 'later']);
    expect(rows.some((r) => r.urgent)).toBe(false);
  });

  it('owed rows are what people owe the person, apart from what they ask', () => {
    const items = [
      feed('ask', askData({ askedAt: hoursAgo(2) }), { who: 'Noor' }),
      feed('owed', askData({ kind: 'owed', askedAt: hoursAgo(50) }), { who: 'Noor' }),
    ];
    expect(waitingRows(items, NOW).flatMap((r) => r.asks.map((a) => a.id))).toEqual(['ask']);
    const [owed] = waitingRows(items, NOW, 'owed');
    expect(owed.asks.map((a) => a.id)).toEqual(['owed']);
    expect(owed.waitingMs).toBe(50 * 3600e3);
  });

  it('waiting time comes from the ask time, null when unknown', () => {
    const rows = waitingRows([
      feed('known', askData({ askedAt: hoursAgo(5) }), { who: 'A' }),
      feed('unknown', askData(), { who: 'B' }),
    ], NOW);
    expect(Object.fromEntries(rows.map((r) => [r.who, r.waitingMs]))).toEqual({ A: 5 * 3600e3, B: null });
  });

  it('keeps legacy asks without who on their own rows, named after the source', () => {
    const rows = waitingRows([feed('x', askData()), feed('y', askData())], NOW);
    expect(rows.map((r) => r.who)).toEqual(['Slack', 'Slack']);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });

  it('ignores tasks, projects and closed asks', () => {
    const rows = waitingRows([
      feed('t', taskData()),
      feed('p', projectData()),
      feed('closed', askData(), { who: 'A', status: 'dismissed', closedAt: hoursAgo(1) }),
    ], NOW);
    expect(rows).toEqual([]);
  });

  it('leaves out a snoozed ask until its time comes', () => {
    const until = new Date(NOW.getTime() + 3_600_000).toISOString();
    const asks = [feed('s', askData(), { who: 'Kim', snoozedUntil: until })];
    expect(waitingRows(asks, NOW)).toEqual([]);
    expect(waitingRows(asks, new Date(Date.parse(until))).map((r) => r.who)).toEqual(['Kim']);
  });

  it('is urgent when any ask in the row is now, and carries the org', () => {
    const rows = waitingRows([
      feed('a', askData({ whoOrg: 'Northwind' }), { who: 'Jordan', urgency: 'later' }),
      feed('b', askData(), { who: 'Jordan', urgency: 'now' }),
    ], NOW);
    expect(rows[0]).toMatchObject({ urgent: true, whoOrg: 'Northwind' });
    expect(rows[0].asks.map((a) => a.id)).toEqual(['b', 'a']);
  });
});
