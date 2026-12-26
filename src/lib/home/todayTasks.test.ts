import { describe, it, expect } from 'vitest';
import { keepOrder, todayTasks } from './todayTasks';
import { NOW, TODAY, askData, feed, task, taskData } from './fixtures';

const YESTERDAY = '2026-10-18';
const ids = (...args: Parameters<typeof todayTasks>) => todayTasks(...args).map((t) => t.id);

describe('todayTasks', () => {
  it('puts what is in progress first, then the timed ones by time, the rest of today, and late ones last, the latest to slip first', () => {
    const tasks = [
      task('late-old', 'n', '2026-10-01'),
      task('today', 'n', TODAY),
      task('at-15', 'n', TODAY, { time: '15:00' }),
      task('late-new', 'n', YESTERDAY),
      task('at-9', 'n', TODAY, { time: '09:00' }),
      task('doing', 'n', TODAY, { state: 'doing' }),
    ];
    expect(ids(tasks, [], TODAY, NOW)).toEqual(['doing', 'at-9', 'at-15', 'today', 'late-new', 'late-old']);
  });

  it('mixes in the tracker tasks the AI sent, late ones among the late', () => {
    const tracker = [feed('c-old', taskData({ key: 'APP-1' }), { due: '2026-10-17' }), feed('c-today', taskData(), { due: TODAY }), feed('c-undated', taskData())];
    const out = todayTasks([task('a-yesterday', 'n', YESTERDAY), task('a-today', 'n', TODAY)], tracker, TODAY, NOW);
    expect(out.map((t) => t.id)).toEqual(['a-today', 'c-today', 'c-undated', 'a-yesterday', 'c-old']);
    expect(out.map((t) => t.overdue)).toEqual([false, false, false, true, true]);
  });

  it('leaves out closed and snoozed tracker tasks, asks, and to-dos that are done, undated or for a later day', () => {
    const items = [
      feed('open', taskData()),
      feed('converted', taskData(), { status: 'converted', closedAt: '2026-10-19T07:00:00.000Z' }),
      feed('snoozed', taskData(), { snoozedUntil: '2026-10-20T06:00:00.000Z' }),
      feed('ask', askData()),
    ];
    const tasks = [task('done', 'n', TODAY, { state: 'done' }), task('undated', 'n', null), task('later', 'n', '2026-10-20')];
    expect(ids(tasks, items, TODAY, NOW)).toEqual(['open']);
  });
});

describe('keepOrder', () => {
  it('keeps the rows where they are when their sort changes', () => {
    expect(keepOrder(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['a', 'b', 'c']);
  });

  it('keeps the place of a row that left, for Undo', () => {
    expect(keepOrder(['a', 'b', 'c'], ['a', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('puts a new row after the one it follows', () => {
    expect(keepOrder(['a', 'b', 'c'], ['a', 'new', 'b', 'c'])).toEqual(['a', 'new', 'b', 'c']);
    expect(keepOrder(['a', 'b'], ['new', 'a', 'b'])).toEqual(['new', 'a', 'b']);
    expect(keepOrder([], ['a', 'b'])).toEqual(['a', 'b']);
  });
});
