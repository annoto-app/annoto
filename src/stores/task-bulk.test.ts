import { describe, it, expect, vi } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { todoBlock } from '../lib/feed/todo';
import { pillAttrs, successorTaskId } from '../lib/editor/repeatTodo';
import { addDays, todayIso } from '../lib/date/day';
import { extractTodos } from '../lib/editor/doc';
import type { ProseMirrorJSON } from '../types/domain';

const TODAY = todayIso();
const TOMORROW = addDays(TODAY, 1);

const repeating = (id: string, text: string): ProseMirrorJSON => ({
  type: 'taskList',
  content: [{
    type: 'taskItem', attrs: { id, state: 'open', checked: false },
    content: [{ type: 'paragraph', content: [{ type: 'text', text: `${text} ` }, { type: 'dueDate', attrs: pillAttrs(TODAY, '', { freq: 'daily', interval: 1 }) }] }],
  }],
});

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, page);
  await s.getState().loadObjectTypes();
  await s.getState().loadObjects();
  const trip = await s.getState().createObjectTitled('Trip');
  await s.getState().saveDoc(trip, { type: 'doc', content: [
    todoBlock({ text: 'Pack', url: null, date: addDays(TODAY, -2), time: '09:00' }, TODAY, 'pack'),
    repeating('water', 'Water the plants'),
  ] });
  const home = await s.getState().createObjectTitled('Home');
  await s.getState().saveDoc(home, { type: 'doc', content: [todoBlock({ text: 'Call Ada', url: null, date: null }, TODAY, 'call')] });
  const seen = () => Object.fromEntries(s.getState().tasks.map((t) => [t.taskId, [t.state, t.date, t.repeat ?? null]]));
  const docOf = async (id: string) => (await repos.objectDocs.get(id))!;
  const pick = (i: number) => Object.fromEntries(Object.entries(seen()).map(([id, row]) => [id, row[i]]));
  return { s, repos, trip, home, seen, states: () => pick(0), days: () => pick(1), docOf };
}
const done = (ids: string[]) => ids.map((taskId) => ({ taskId, state: 'done' as const }));

describe('editTasks', () => {
  it('finishes to-dos of several notes, a repeating one included, and its result puts every one back', async () => {
    const { s, trip, home, seen, states, docOf } = await setup();
    await s.getState().setTaskState('call', 'doing');
    const before = seen();
    const docs = [await docOf(trip), await docOf(home)];

    const { back, failed } = await s.getState().editTasks(done(['pack', 'water', 'call']));

    expect(failed).toBe(0);
    expect(back).toHaveLength(3);
    expect(states()).toMatchObject({ pack: 'done', water: 'done', call: 'done' });
    expect(seen()[successorTaskId('water')]).toEqual(['open', TOMORROW, 'FREQ=DAILY']);

    await s.getState().editTasks(back);

    expect(seen()).toEqual(before);
    expect([await docOf(trip), await docOf(home)].map(extractTodos)).toEqual(docs.map(extractTodos));
  });

  it('leaves alone what is already so', async () => {
    const { s } = await setup();
    await s.getState().setTaskState('pack', 'done');
    const { back, failed } = await s.getState().editTasks(done(['pack']));
    expect({ back, failed }).toEqual({ back: [], failed: 0 });
  });

  it('moves days and puts them back, taking off a date that was not there', async () => {
    const { s, seen, days, home, docOf } = await setup();
    const before = seen();
    const doc = await docOf(home);
    const { back } = await s.getState().editTasks(['pack', 'call'].map((taskId) => ({ taskId, date: TOMORROW })));
    expect(days()).toMatchObject({ pack: TOMORROW, call: TOMORROW });
    await s.getState().editTasks(back);
    expect(seen()).toEqual(before);
    expect(extractTodos(await docOf(home))).toEqual(extractTodos(doc));
  });

  it('counts what could not be written, keeps the rest, and undoes only that', async () => {
    const { s, repos, home, states } = await setup();
    const save = repos.objectDocs.save.bind(repos.objectDocs);
    const spy = vi.spyOn(repos.objectDocs, 'save').mockImplementation((id, ...rest) => (id === home ? Promise.reject(new Error('disk full')) : save(id, ...rest)));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { back, failed } = await s.getState().editTasks(done(['pack', 'call', 'gone']));

    expect(failed).toBe(2); // 'call' could not be saved, 'gone' is not there
    expect(back).toEqual([{ taskId: 'pack', state: 'open' }]);
    expect(states()).toMatchObject({ pack: 'done', call: 'open' });
    spy.mockRestore();
    logged.mockRestore();
  });

  it('gives a task object its own status back, not merely "to do"', async () => {
    const { s } = await setup();
    const typeId = await s.getState().createType({ name: 'Bug' });
    await s.getState().updateType(typeId, { properties: [
      { id: 'status', name: 'Status', kind: 'label', choices: ['Blocked', 'Todo', 'Done'] },
      { id: 'due', name: 'Due', kind: 'date' },
    ] });
    const id = await s.getState().createObjectTitled('Crash', typeId);
    await s.getState().setPropertyValue(id, 'status', 'Blocked');
    await s.getState().loadTasks();
    const taskId = `obj:${id}`;
    const value = () => s.getState().objects.find((o) => o.id === id)!.properties;

    const first = await s.getState().editTasks(done([taskId]));
    expect(value()).toMatchObject({ status: 'Done' });
    await s.getState().editTasks(first.back);
    expect(value()).toMatchObject({ status: 'Blocked' });

    const moved = await s.getState().editTasks([{ taskId, date: TOMORROW }]);
    expect(value()).toMatchObject({ due: TOMORROW });
    await s.getState().editTasks(moved.back);
    expect(value()?.due ?? null).toBeNull();
  });
});
