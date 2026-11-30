import { describe, it, expect } from 'vitest';
import { bucketTasks } from './buckets';
import type { TaskItem } from './types';

function task(
  overrides: Partial<TaskItem> & { taskId: string },
): TaskItem {
  return {
    objectId: 'obj-1',
    text: 'task',
    state: 'open',
    date: null,
    kind: 'todo',
    sourceTitle: 'Source',
    sourceTypeId: 'type-1',
    ...overrides,
  };
}

const TODAY = '2026-06-12';
const YESTERDAY = '2026-06-11';
const TOMORROW = '2026-06-13';

describe('bucketTasks', () => {
  it('buckets overdue: past date + not done', () => {
    const t = task({ taskId: 't1', date: YESTERDAY, state: 'open' });
    const result = bucketTasks([t], TODAY);
    expect(result.overdue).toHaveLength(1);
    expect(result.overdue[0].taskId).toBe('t1');
    expect(result.today).toHaveLength(0);
    expect(result.upcoming).toHaveLength(0);
    expect(result.none).toHaveLength(0);
    expect(result.done).toHaveLength(0);
  });

  it('buckets today: date === today + not done', () => {
    const t = task({ taskId: 't2', date: TODAY, state: 'open' });
    const result = bucketTasks([t], TODAY);
    expect(result.today).toHaveLength(1);
    expect(result.today[0].taskId).toBe('t2');
    expect(result.overdue).toHaveLength(0);
  });

  it('buckets upcoming: date > today + not done', () => {
    const t = task({ taskId: 't3', date: TOMORROW, state: 'doing' });
    const result = bucketTasks([t], TODAY);
    expect(result.upcoming).toHaveLength(1);
    expect(result.upcoming[0].taskId).toBe('t3');
  });

  it('buckets none: no date + not done', () => {
    const t = task({ taskId: 't4', date: null, state: 'open' });
    const result = bucketTasks([t], TODAY);
    expect(result.none).toHaveLength(1);
    expect(result.none[0].taskId).toBe('t4');
  });

  it('buckets done: state done regardless of date', () => {
    const noDate = task({ taskId: 't5', date: null, state: 'done' });
    const pastDate = task({ taskId: 't6', date: YESTERDAY, state: 'done' });
    const futureDate = task({ taskId: 't7', date: TOMORROW, state: 'done' });
    const todayDate = task({ taskId: 't8', date: TODAY, state: 'done' });
    const result = bucketTasks([noDate, pastDate, futureDate, todayDate], TODAY);
    expect(result.done.map((t) => t.taskId)).toEqual(['t5', 't6', 't7', 't8']);
    expect(result.overdue).toHaveLength(0);
    expect(result.today).toHaveLength(0);
    expect(result.upcoming).toHaveLength(0);
    expect(result.none).toHaveLength(0);
  });

  it('overdue excludes done tasks (done with past date goes to done, not overdue)', () => {
    const donePast = task({ taskId: 't9', date: YESTERDAY, state: 'done' });
    const result = bucketTasks([donePast], TODAY);
    expect(result.overdue).toHaveLength(0);
    expect(result.done).toHaveLength(1);
  });

  it('carried-over semantics: doing with past date lands in overdue (not upcoming/none)', () => {
    const carried = task({ taskId: 't10', date: YESTERDAY, state: 'doing' });
    const result = bucketTasks([carried], TODAY);
    expect(result.overdue).toHaveLength(1);
    expect(result.overdue[0].taskId).toBe('t10');
  });

  it('preserves input order within each bucket', () => {
    const a = task({ taskId: 'a', date: null, state: 'open' });
    const b = task({ taskId: 'b', date: null, state: 'open' });
    const c = task({ taskId: 'c', date: null, state: 'open' });
    const result = bucketTasks([a, b, c], TODAY);
    expect(result.none.map((t) => t.taskId)).toEqual(['a', 'b', 'c']);
  });

  it('empty input produces empty buckets', () => {
    const result = bucketTasks([], TODAY);
    expect(result.overdue).toHaveLength(0);
    expect(result.today).toHaveLength(0);
    expect(result.upcoming).toHaveLength(0);
    expect(result.none).toHaveLength(0);
    expect(result.done).toHaveLength(0);
  });

  it('mixed bag of tasks routes to correct buckets', () => {
    const tasks = [
      task({ taskId: 'overdue', date: YESTERDAY, state: 'open' }),
      task({ taskId: 'today-task', date: TODAY, state: 'open' }),
      task({ taskId: 'upcoming-task', date: TOMORROW, state: 'open' }),
      task({ taskId: 'no-date', date: null, state: 'open' }),
      task({ taskId: 'done-task', date: null, state: 'done' }),
    ];
    const result = bucketTasks(tasks, TODAY);
    expect(result.overdue.map((t) => t.taskId)).toEqual(['overdue']);
    expect(result.today.map((t) => t.taskId)).toEqual(['today-task']);
    expect(result.upcoming.map((t) => t.taskId)).toEqual(['upcoming-task']);
    expect(result.none.map((t) => t.taskId)).toEqual(['no-date']);
    expect(result.done.map((t) => t.taskId)).toEqual(['done-task']);
  });
});
