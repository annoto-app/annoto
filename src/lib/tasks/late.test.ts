import { describe, it, expect } from 'vitest';
import { isLate, lateText } from './late';
import type { TaskItem } from './types';

const TODAY = '2026-12-16';
const todo = (date: string | null, state: TaskItem['state'] = 'open'): TaskItem => ({ taskId: 't', objectId: 'n', text: 't', state, date, kind: 'todo', sourceTitle: 'Plan', sourceTypeId: 'page' });

describe('isLate', () => {
  it('is an open to-do whose day went by, and no other', () => {
    expect(isLate(todo('2026-12-15'), TODAY)).toBe(true);
    expect(isLate(todo('2026-12-15', 'doing'), TODAY)).toBe(true);
    for (const t of [todo(TODAY), todo('2026-12-17'), todo(null), todo('2026-12-15', 'done')]) expect(isLate(t, TODAY)).toBe(false);
  });
});

describe('lateText', () => {
  it('counts days, then weeks, then months', () => {
    expect(['2026-12-15', '2026-12-14', '2026-12-03', '2026-12-02', '2026-10-18', '2026-10-17', '2026-06-16'].map((d) => lateText(d, TODAY)))
      .toEqual(['1 day late', '2 days late', '13 days late', '2 weeks late', '8 weeks late', '2 months late', '6 months late']);
  });
});
