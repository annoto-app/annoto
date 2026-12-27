import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createCalendarRepo } from './CalendarRepo';
import type { Occurrence } from '../calendar/types';

const NOW = '2026-10-19T08:00:00.000Z';
/** A local wall-clock time on 2026-10-<day>, as an ISO instant. */
const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m).toISOString();
const occ = (key: string, start: string, end: string, extra: Partial<Occurrence> = {}): Occurrence => ({
  key, calendarId: 'c1', start, end, allDay: false, title: key, location: null, description: null, attendees: [], videoUrl: null, ...extra,
});

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  return { db, repo: createCalendarRepo(db) };
}

describe('CalendarRepo', () => {
  it("returns a day's occurrences in start order, with every field", async () => {
    const { repo } = await setup();
    const ten = occ('ten', at(19, 10), at(19, 11), { attendees: [{ name: 'Tom', email: 'tom@x.org' }, { name: 'Sam', email: null }], videoUrl: 'https://meet.google.com/x', location: 'Sala', description: 'Agenda' });
    await repo.replace('c1', [ten, occ('nine', at(19, 9), at(19, 9, 30)), occ('next', at(20, 9), at(20, 10))], NOW);
    const day = await repo.onDay('2026-10-19');
    expect(day.map((o) => o.key)).toEqual(['nine', 'ten']);
    expect(day[1]).toEqual(ten);
  });

  it('reads rows cached before emails were kept as names with no email', async () => {
    const { db, repo } = await setup();
    await repo.replace('c1', [occ('old', at(19, 9), at(19, 10))], NOW);
    await db.execute('UPDATE calendar_events SET attendees = ?', ['["Tom", 7]']);
    expect((await repo.onDay('2026-10-19'))[0].attendees).toEqual([{ name: 'Tom', email: null }]);
  });

  it('remembers who an email is (the latest answer wins), what was refused, and who was left out of a note', async () => {
    const { repo } = await setup();
    await repo.rememberPerson('tom@x.org', 'p1');
    await repo.rememberPerson('tom@x.org', 'p2');
    await repo.refuseProposal('m@x.org', 'mg');
    await repo.refuseProposal('z@x.org', null);
    await repo.leaveOut('n1', 'out@x.org');
    expect(await repo.attendeeMemory()).toEqual({ is: { 'tom@x.org': 'p2' }, refused: { 'm@x.org': ['mg'], 'z@x.org': [''] }, leftOut: { n1: ['out@x.org'] } });
  });

  it('a refresh never leaves the day empty for who reads it meanwhile', async () => {
    const { db, repo } = await setup();
    await repo.replace('c1', [occ('stays', at(19, 9), at(19, 10)), occ('goes', at(19, 11), at(19, 12))], NOW);
    const seen: string[][] = [];
    const watched = createCalendarRepo({ ...db, execute: async (query, params) => {
      const result = await db.execute(query, params);
      seen.push((await repo.onDay('2026-10-19')).map((o) => o.key));
      return result;
    } });
    await watched.replace('c1', [occ('stays', at(19, 9), at(19, 10)), occ('comes', at(19, 14), at(19, 15))], NOW);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((keys) => keys.includes('stays'))).toBe(true);
    expect(seen.at(-1)).toEqual(['stays', 'comes']);
  });

  it("a new snapshot replaces that calendar's rows only", async () => {
    const { repo } = await setup();
    await repo.replace('c1', [occ('a', at(19, 9), at(19, 10))], NOW);
    await repo.replace('c2', [occ('b', at(19, 11), at(19, 12), { calendarId: 'c2' })], NOW);
    await repo.replace('c1', [occ('c', at(19, 13), at(19, 14))], NOW);
    expect((await repo.onDay('2026-10-19')).map((o) => o.key)).toEqual(['b', 'c']);
  });

  it('a meeting across midnight shows on both days; one ending at midnight does not spill over', async () => {
    const { repo } = await setup();
    await repo.replace('c1', [occ('late', at(19, 23, 30), at(20, 0, 30)), occ('upto', at(19, 22), at(20, 0))], NOW);
    expect((await repo.onDay('2026-10-19')).map((o) => o.key)).toEqual(['upto', 'late']);
    expect((await repo.onDay('2026-10-20')).map((o) => o.key)).toEqual(['late']);
  });

  it('an all-day event covers its days, the end excluded', async () => {
    const { repo } = await setup();
    await repo.replace('c1', [occ('trip', '2026-10-19', '2026-10-21', { allDay: true })], NOW);
    expect((await repo.onDay('2026-10-19')).map((o) => o.key)).toEqual(['trip']);
    expect((await repo.onDay('2026-10-20')).map((o) => o.key)).toEqual(['trip']);
    expect(await repo.onDay('2026-10-21')).toEqual([]);
  });

  it('reads a range of days at once, with what only reaches into it', async () => {
    const { repo } = await setup();
    await repo.replace('c1', [
      occ('before', at(17, 9), at(17, 10)), occ('trip', '2026-10-16', '2026-10-20', { allDay: true }), occ('in', at(20, 9), at(20, 10)), occ('after', at(22, 9), at(22, 10)),
    ], NOW);
    expect((await repo.between('2026-10-19', '2026-10-21')).map((o) => o.key)).toEqual(['trip', 'in']);
  });

  it('stores thousands of occurrences', async () => {
    const { repo } = await setup();
    await repo.replace('c1', Array.from({ length: 3000 }, (_, i) => occ(`k${i}`, at(19, 9), at(19, 10))), NOW);
    expect(await repo.onDay('2026-10-19')).toHaveLength(3000);
    expect((await repo.statuses())[0].eventCount).toBe(3000);
  });

  it('a failure keeps the last good events and says why', async () => {
    const { repo } = await setup();
    await repo.replace('c1', [occ('a', at(19, 9), at(19, 10))], NOW);
    await repo.recordFailure('c1', 'Not a calendar file', '2026-10-19T09:00:00.000Z');
    expect(await repo.statuses()).toEqual([{ calendarId: 'c1', lastAttemptAt: '2026-10-19T09:00:00.000Z', lastSuccessAt: NOW, error: 'Not a calendar file', eventCount: 1 }]);
    expect(await repo.onDay('2026-10-19')).toHaveLength(1);
    await repo.replace('c1', [], '2026-10-19T10:00:00.000Z');
    expect((await repo.statuses())[0]).toMatchObject({ error: null, lastSuccessAt: '2026-10-19T10:00:00.000Z', eventCount: 0 });
  });

  it('a first fetch that fails has no last success', async () => {
    const { repo } = await setup();
    await repo.recordFailure('c1', 'No connection', NOW);
    expect(await repo.statuses()).toEqual([{ calendarId: 'c1', lastAttemptAt: NOW, lastSuccessAt: null, error: 'No connection', eventCount: 0 }]);
  });

  it('removing a calendar removes its events and status', async () => {
    const { repo } = await setup();
    await repo.replace('c1', [occ('a', at(19, 9), at(19, 10))], NOW);
    await repo.remove('c1');
    expect(await repo.onDay('2026-10-19')).toEqual([]);
    expect(await repo.statuses()).toEqual([]);
  });

  it('migrating twice is harmless', async () => {
    const { db, repo } = await setup();
    await runMigrations(db);
    await repo.replace('c1', [occ('a', at(19, 9), at(19, 10))], NOW);
    expect(await repo.onDay('2026-10-19')).toHaveLength(1);
  });

  it('remembers which note belongs to which meeting, out of the notes themselves', async () => {
    const { repo } = await setup();
    expect(await repo.noteLinks()).toEqual({});
    await repo.linkNote('w1@2026-10-19T09:30:00.000Z', 'note-1');
    await repo.linkNote('w1@2026-10-19T09:30:00.000Z', 'note-2');
    await repo.linkNote('x', 'note-3');
    expect(await repo.noteLinks()).toEqual({ 'w1@2026-10-19T09:30:00.000Z': 'note-2', x: 'note-3' });
    await repo.remove('c1');
    expect(await repo.noteLinks()).toEqual({ 'w1@2026-10-19T09:30:00.000Z': 'note-2', x: 'note-3' });
  });
});
