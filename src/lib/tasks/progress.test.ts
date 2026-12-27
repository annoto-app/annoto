import { describe, expect, it } from 'vitest';
import { progressLabel, todoProgress } from './progress';
import type { TaskItem, TaskState } from './types';

const task = (objectId: string, state: TaskState, kind: TaskItem['kind'] = 'todo'): TaskItem => ({
  taskId: `${objectId}-${state}-${kind}`, objectId, text: 'x', state, date: null, kind, sourceTitle: 'x', sourceTypeId: 't',
});

describe('todoProgress', () => {
  it('counts the to-dos written in each note, not the note as a task of its own', () => {
    const tasks = [task('web', 'done'), task('web', 'doing'), task('web', 'open'), task('web', 'doing', 'object'), task('trip', 'done')];
    expect(todoProgress(tasks, 'web')).toEqual({ done: 1, total: 3 });
    expect(todoProgress(tasks, 'trip')).toEqual({ done: 1, total: 1 });
  });

  it('is null for a note with no to-dos', () => {
    expect(todoProgress([task('web', 'open', 'object')], 'web')).toBeNull();
  });

  it('counts a list of tasks once, however many rows ask', () => {
    const tasks = [task('web', 'done')];
    expect(todoProgress(tasks, 'web')).toBe(todoProgress(tasks, 'web'));
  });
});

it('says the count in words', () => {
  expect(progressLabel({ done: 1, total: 4 })).toBe('1 of 4 to-dos done');
  expect(progressLabel({ done: 0, total: 1 })).toBe('0 of 1 to-do done');
});
