import { describe, it, expect } from 'vitest';
import { selectDailyTasks } from './dailyRollover';
import type { TaskItem } from './types';

// ── helpers ───────────────────────────────────────────────────────────────────

function task(overrides: Partial<TaskItem> & { taskId: string }): TaskItem {
  return {
    objectId: 'obj-other',
    text: 'task',
    state: 'open',
    date: null,
    kind: 'todo',
    sourceTitle: 'Source',
    sourceTypeId: 'type-1',
    ...overrides,
  };
}

const DAY = '2026-06-12';
const YESTERDAY = '2026-06-11';
const TWO_DAYS_AGO = '2026-06-10';
const TOMORROW = '2026-06-13';
const DAILY_OBJ = 'daily-obj-today';

// ── selectDailyTasks ─────────────────────────────────────────────────────────

describe('selectDailyTasks', () => {
  it('returns empty groups when tasks list is empty', () => {
    const result = selectDailyTasks([], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(0);
    expect(result.dueToday).toHaveLength(0);
  });

  it('carried: includes overdue (date < day) tasks from OTHER objects that are not done', () => {
    const t = task({ taskId: 't1', date: YESTERDAY, objectId: 'obj-other', state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(1);
    expect(result.carried[0].taskId).toBe('t1');
  });

  it('carried: includes doing-state overdue tasks from other objects', () => {
    const t = task({ taskId: 't2', date: YESTERDAY, objectId: 'obj-other', state: 'doing' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(1);
  });

  it('carried: includes overdue tasks from PAST daily objects (objectId !== dailyObjectId)', () => {
    const pastDailyId = 'daily-sep-10';
    const t = task({ taskId: 't3', date: TWO_DAYS_AGO, objectId: pastDailyId, state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(1);
    expect(result.carried[0].taskId).toBe('t3');
  });

  it('carried: excludes done tasks even if overdue', () => {
    const t = task({ taskId: 't4', date: YESTERDAY, objectId: 'obj-other', state: 'done' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(0);
  });

  it('carried: excludes the daily OWN todos even with a past date (already in the editor)', () => {
    const t = task({ taskId: 'own-past', date: YESTERDAY, objectId: DAILY_OBJ, state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(0);
    expect(result.dueToday).toHaveLength(0);
  });

  it('carried: excludes tasks with no date', () => {
    const t = task({ taskId: 't5', date: null, objectId: 'obj-other', state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(0);
  });

  it('carried: excludes tasks due today (date === day)', () => {
    const t = task({ taskId: 't6', date: DAY, objectId: 'obj-other', state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(0);
  });

  it('carried: excludes future tasks', () => {
    const t = task({ taskId: 't7', date: TOMORROW, objectId: 'obj-other', state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.carried).toHaveLength(0);
  });

  it('dueToday: includes open tasks with date === day from other objects', () => {
    const t = task({ taskId: 't8', date: DAY, objectId: 'obj-other', state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.dueToday).toHaveLength(1);
    expect(result.dueToday[0].taskId).toBe('t8');
  });

  it('dueToday: includes doing-state tasks due today from other objects', () => {
    const t = task({ taskId: 't9', date: DAY, objectId: 'obj-other', state: 'doing' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.dueToday).toHaveLength(1);
  });

  it('dueToday: excludes today tasks that live IN the daily object itself', () => {
    // These are already visible in the editor body — no duplication
    const t = task({ taskId: 't10', date: DAY, objectId: DAILY_OBJ, state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.dueToday).toHaveLength(0);
  });

  it('dueToday: excludes done tasks due today', () => {
    const t = task({ taskId: 't11', date: DAY, objectId: 'obj-other', state: 'done' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.dueToday).toHaveLength(0);
  });

  it('dueToday: excludes overdue tasks (those go into carried)', () => {
    const t = task({ taskId: 't12', date: YESTERDAY, objectId: 'obj-other', state: 'open' });
    const result = selectDailyTasks([t], DAY, DAILY_OBJ);
    expect(result.dueToday).toHaveLength(0);
    expect(result.carried).toHaveLength(1);
  });

  it('preserves input order within each group', () => {
    const a = task({ taskId: 'a', date: YESTERDAY, objectId: 'obj-1', state: 'open' });
    const b = task({ taskId: 'b', date: TWO_DAYS_AGO, objectId: 'obj-2', state: 'open' });
    const c = task({ taskId: 'c', date: YESTERDAY, objectId: 'obj-3', state: 'doing' });
    const result = selectDailyTasks([a, b, c], DAY, DAILY_OBJ);
    expect(result.carried.map((t) => t.taskId)).toEqual(['a', 'b', 'c']);
  });

  it('preserves input order for dueToday group', () => {
    const x = task({ taskId: 'x', date: DAY, objectId: 'obj-x', state: 'open' });
    const y = task({ taskId: 'y', date: DAY, objectId: 'obj-y', state: 'doing' });
    const result = selectDailyTasks([x, y], DAY, DAILY_OBJ);
    expect(result.dueToday.map((t) => t.taskId)).toEqual(['x', 'y']);
  });

  it('partitions mixed tasks correctly across carried and dueToday', () => {
    const tasks = [
      task({ taskId: 'carried-1', date: YESTERDAY, objectId: 'obj-a', state: 'open' }),
      task({ taskId: 'due-today-1', date: DAY, objectId: 'obj-b', state: 'open' }),
      task({ taskId: 'done-ignored', date: YESTERDAY, objectId: 'obj-c', state: 'done' }),
      task({ taskId: 'no-date-ignored', date: null, objectId: 'obj-d', state: 'open' }),
      task({ taskId: 'daily-own-ignored', date: DAY, objectId: DAILY_OBJ, state: 'open' }),
      task({ taskId: 'future-ignored', date: TOMORROW, objectId: 'obj-e', state: 'open' }),
    ];
    const result = selectDailyTasks(tasks, DAY, DAILY_OBJ);
    expect(result.carried.map((t) => t.taskId)).toEqual(['carried-1']);
    expect(result.dueToday.map((t) => t.taskId)).toEqual(['due-today-1']);
  });
});
