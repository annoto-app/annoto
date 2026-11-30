import { describe, it, expect } from 'vitest';
import { taskItemsToRows } from './blockSource';
import type { TaskItem } from '../tasks/types';

const item: TaskItem = {
  taskId: 't1', objectId: 'o9', text: 'Call venue', state: 'doing', date: '2026-09-10',
  kind: 'todo', sourceTitle: 'Daily · Sep 10', sourceTypeId: 'daily',
};

describe('taskItemsToRows', () => {
  it('maps a TaskItem to a queryable BlockRow', () => {
    const [row] = taskItemsToRows([item]);
    expect(row).toMatchObject({
      id: 't1', entity: 'block', objectId: 'o9', title: 'Call venue', state: 'doing',
      checked: false, due: '2026-09-10', parent: 'Daily · Sep 10', parentTypeId: 'daily', tags: [], created: null,
    });
  });
  it('checked reflects done state', () => {
    const [row] = taskItemsToRows([{ ...item, state: 'done' }]);
    expect(row.checked).toBe(true);
  });
});
