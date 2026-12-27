// @vitest-environment jsdom
import { beforeEach, describe, it, expect } from 'vitest';
import { askData, feed, task } from './fixtures';
import { doneNames, doneToday, isEvening, logDone, loggedDone } from './dayEnd';

const TODAY = '2026-12-16';
const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m);

beforeEach(() => localStorage.clear());

describe('isEvening', () => {
  it('starts at 17:00 once no meeting is left, and at 20:00 whatever is left', () => {
    expect([isEvening(at(16, 59), 0), isEvening(at(17), 0), isEvening(at(19, 59), 1), isEvening(at(20), 1)]).toEqual([false, true, false, true]);
  });
});

describe('what got done', () => {
  const before = [task('late', 'n', '2026-12-14'), task('today', 'n', TODAY, { state: 'doing' }), task('undated', 'n', null), task('old', 'n', '2026-12-10', { state: 'done' })];
  const after = before.map((t) => (t.taskId === 'today' ? t : { ...t, state: 'done' as const }));

  it('keeps the to-dos ticked today, whatever their day, and starts again the day after', () => {
    logDone(before, after, TODAY);
    expect(loggedDone(TODAY)).toEqual(['late', 'undated']);
    logDone(after, after.map((t) => ({ ...t, state: 'done' as const })), TODAY);
    expect(loggedDone(TODAY)).toEqual(['late', 'undated', 'today']);
    expect(loggedDone('2026-12-17')).toEqual([]);
    logDone([task('next', 'n', null)], [task('next', 'n', null, { state: 'done' })], '2026-12-17');
    expect(loggedDone('2026-12-17')).toEqual(['next']);
  });

  it('takes nothing from the first read after a start, nor from a broken log', () => {
    logDone([], after, TODAY);
    expect(loggedDone(TODAY)).toEqual([]);
    localStorage.setItem('annoto.home.doneToday', '{"day":3');
    expect(loggedDone(TODAY)).toEqual([]);
  });

  it('counts ticked to-dos still done, those done and dated today, and asks marked done today', () => {
    const tasks = [task('late', 'n', '2026-12-14', { state: 'done' }), task('unticked', 'n', null), task('today', 'n', TODAY, { state: 'done' }), task('old', 'n', '2026-12-10', { state: 'done' })];
    const closed = [
      feed('now', askData(), { status: 'dismissed', closedAt: at(11).toISOString() }),
      feed('before', askData(), { status: 'dismissed', closedAt: new Date(2026, 11, 15, 23).toISOString() }),
      feed('todo', askData(), { status: 'converted', closedAt: at(11).toISOString() }),
    ];
    const done = doneToday(tasks, ['late', 'unticked'], closed, TODAY);
    expect(done.todos.map((t) => t.taskId)).toEqual(['late', 'today']);
    expect(done.items.map((i) => i.id)).toEqual(['now']);
  });
});

describe('doneNames', () => {
  it('names a to-do by its words and an ask by who asked', () => {
    const todos = [task('t', 'n', TODAY, { text: 'Book the venue', state: 'done' }), task('u', 'n', TODAY, { text: '', state: 'done' })];
    const items = [feed('a', askData(), { who: 'Ada', title: 'Approve the mockups' }), feed('b', askData(), { title: 'Fix the footer' })];
    expect(doneNames({ todos, items })).toEqual(['Book the venue', 'Untitled', 'Ada: Approve the mockups', 'Fix the footer']);
  });
});
