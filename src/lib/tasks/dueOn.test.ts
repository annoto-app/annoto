import { describe, it, expect } from 'vitest';
import { dueOn } from './dueOn';
import type { TaskItem } from './types';

const DAY = '2026-06-12';
const task = (taskId: string, extra: Partial<TaskItem> = {}): TaskItem => ({ taskId, objectId: 'other', text: taskId, state: 'open', date: DAY, kind: 'todo', sourceTitle: 'Source', sourceTypeId: 'page', ...extra });

describe('dueOn', () => {
  it('gives what other notes have for the day, open or in progress, in their order', () => {
    const tasks = [
      task('a'), task('b', { state: 'doing' }), task('done', { state: 'done' }), task('own', { objectId: 'daily' }),
      task('before', { date: '2026-06-11' }), task('after', { date: '2026-06-13' }), task('undated', { date: null }), task('c'),
    ];
    expect(dueOn(tasks, DAY, 'daily').map((t) => t.taskId)).toEqual(['a', 'b', 'c']);
  });
});
