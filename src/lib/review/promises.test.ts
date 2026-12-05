import { describe, expect, it } from 'vitest';
import { askData, feed } from '../home/fixtures';
import { LOCAL_SOURCE } from '../home/promises';
import { hasPromises, weekPromises } from './promises';

const MONDAY = '2026-11-30';
const at = (day: string) => `${day}T12:00:00.000Z`;
const mine = (id: string, found: string, extra: Parameters<typeof feed>[2] = {}) =>
  feed(id, askData({ noteId: 'm1' }), { source: LOCAL_SOURCE, occurredAt: at(found), ...extra });
const owed = (id: string, asked: string, extra: Parameters<typeof feed>[2] = {}) =>
  feed(id, askData({ kind: 'owed' }), { source: 'gmail', occurredAt: at(asked), ...extra });

describe('weekPromises', () => {
  it('yours still open by the week’s end, soonest due first; not the ones found after it, nor asks from an AI', () => {
    const open = [
      mine('later', '2026-12-01'),
      mine('soon', '2026-11-29', { due: '2026-12-02' }),
      mine('after', '2026-12-08'),
      feed('slack', askData(), { occurredAt: at('2026-12-01') }),
    ];
    expect(weekPromises(open, [], MONDAY).open.map((i) => i.id)).toEqual(['soon', 'later']);
  });

  it('kept: yours marked done or made a to-do within the week', () => {
    const closed = [
      mine('done', '2026-11-20', { status: 'dismissed', closedAt: at('2026-12-02') }),
      mine('todo', '2026-11-30', { status: 'converted', closedAt: at('2026-12-06') }),
      mine('before', '2026-11-20', { status: 'dismissed', closedAt: at('2026-11-29') }),
      feed('ai', askData(), { status: 'dismissed', closedAt: at('2026-12-02') }),
    ];
    expect(weekPromises([], closed, MONDAY).kept.map((i) => i.id)).toEqual(['done', 'todo']);
  });

  it('owed to you, from any source, the longest waiting first', () => {
    const open = [owed('new', '2026-12-04'), owed('old', '2026-11-25', { source: LOCAL_SOURCE }), owed('next', '2026-12-09')];
    const week = weekPromises(open, [], MONDAY);
    expect(week.owed.map((i) => i.id)).toEqual(['old', 'new']);
    expect(hasPromises(week)).toBe(true);
    expect(hasPromises(weekPromises([], [], MONDAY))).toBe(false);
  });
});
