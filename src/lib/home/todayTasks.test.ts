import { describe, it, expect } from 'vitest';
import { todayTasks } from './todayTasks';
import { TODAY, feed, obj, task, taskData } from './fixtures';

const YESTERDAY = '2026-10-18';
const objects = [obj('proj', 'tproj', 'Tax alignment'), obj('daily', 'td', TODAY)];

describe('todayTasks', () => {
  it('puts overdue before today, oldest due first, mixing Annoto and ClickUp', () => {
    const tasks = [task('a-today', 'daily', TODAY), task('a-yesterday', 'daily', YESTERDAY)];
    const clickup = [feed('c-old', taskData({ key: 'APP-1' }), { due: '2026-10-17' })];
    const out = todayTasks(tasks, clickup, objects, 'tproj', TODAY);
    expect(out.map((t) => (t.kind === 'annoto' ? t.task.taskId : t.item.id))).toEqual(['c-old', 'a-yesterday', 'a-today']);
    expect(out.map((t) => t.overdue)).toEqual([true, true, false]);
  });

  it('a ClickUp task due today is not overdue, due yesterday is', () => {
    const out = todayTasks([], [feed('t', taskData(), { due: TODAY }), feed('y', taskData(), { due: YESTERDAY })], objects, 'tproj', TODAY);
    expect(Object.fromEntries(out.map((t) => [t.kind === 'clickup' ? t.item.id : '', t.overdue]))).toEqual({ t: false, y: true });
  });

  it('shows every open ClickUp task item, never closed ones, asks or projects', () => {
    const items = [
      feed('open', taskData(), { due: null }),
      feed('converted', taskData(), { status: 'converted', closedAt: '2026-10-19T07:00:00.000Z' }),
      feed('ask', { kind: 'ask', whoOrg: null, related: [], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null }),
    ];
    expect(todayTasks([], items, objects, 'tproj', TODAY).map((t) => (t.kind === 'clickup' ? t.item.id : ''))).toEqual(['open']);
  });

  it('names the Project an Annoto task lives in', () => {
    const out = todayTasks([task('in-proj', 'proj', TODAY), task('in-daily', 'daily', TODAY)], [], objects, 'tproj', TODAY);
    expect(out.map((t) => (t.kind === 'annoto' ? t.projectTitle : 'x'))).toEqual(['Tax alignment', null]);
  });

  it('skips done and undated Annoto tasks', () => {
    const out = todayTasks([task('done', 'daily', TODAY, { state: 'done' }), task('none', 'daily', null)], [], objects, 'tproj', TODAY);
    expect(out).toEqual([]);
  });

  it('keeps a legacy ClickUp row with empty fields', () => {
    expect(() => todayTasks([], [feed('legacy', taskData())], objects, null, TODAY)).not.toThrow();
    expect(todayTasks([], [feed('legacy', taskData())], objects, null, TODAY)).toHaveLength(1);
  });
});
