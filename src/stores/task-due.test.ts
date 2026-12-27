import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { docPlainText } from '../lib/editor/doc';
import { todoBlock } from '../lib/feed/todo';
import { addDays, todayIso } from '../lib/date/day';

const TODAY = todayIso();
const TOMORROW = addDays(TODAY, 1);

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjectTypes();
  await s.getState().loadObjects();
  const note = await s.getState().createObjectTitled('Trip');
  await s.getState().saveDoc(note, { type: 'doc', content: [
    todoBlock({ text: 'Pack', url: null, date: addDays(TODAY, -2), time: '09:00' }, TODAY, 'pack'),
    todoBlock({ text: 'Book', url: null, date: TODAY }, TODAY, 'book'),
  ] });
  const dates = () => Object.fromEntries(s.getState().tasks.map((t) => [t.taskId, t.date]));
  return { s, repos, note, dates };
}

describe('moving to-dos to another day', () => {
  it('moves several to-dos of a note at once, and its result puts them back', async () => {
    const { s, repos, note, dates } = await setup();
    const text = async () => docPlainText((await repos.objectDocs.get(note))!);
    const before = await text();
    const reloads = s.getState().docReplacedVersion;
    const { back } = await s.getState().editTasks([{ taskId: 'pack', date: TOMORROW }, { taskId: 'book', date: TOMORROW }]);
    expect(dates()).toEqual({ pack: TOMORROW, book: TOMORROW });
    expect(s.getState().tasks.find((t) => t.taskId === 'pack')?.time).toBe('09:00');
    expect(s.getState().docReplacedVersion).toBe(reloads + 1); // an editor open on the note shows the new days
    expect(s.getState().docReplacedIds).toEqual([note]);
    await s.getState().editTasks(back);
    expect(dates()).toEqual({ pack: addDays(TODAY, -2), book: TODAY });
    expect(await text()).toBe(before);
  });

  it('a second move to the same day changes nothing, so the first one can still be undone', async () => {
    const { s, repos, note } = await setup();
    await s.getState().editTasks([{ taskId: 'pack', date: TOMORROW }]);
    const moved = await repos.objectDocs.get(note);
    const reloads = s.getState().docReplacedVersion;
    expect((await s.getState().editTasks([{ taskId: 'pack', date: TOMORROW }])).back).toEqual([]);
    expect(await repos.objectDocs.get(note)).toEqual(moved);
    expect(s.getState().docReplacedVersion).toBe(reloads);
  });

  it("a Daily note's to-do takes a date of its own, and loses it again on the way back", async () => {
    const { s, dates } = await setup();
    await s.getState().captureBlock('today', 'Call', todoBlock({ text: 'Call', url: null, date: null }, TODAY, 'call'));
    await s.getState().loadTasks();
    expect(dates().call).toBe(TODAY); // the note's day
    const { back } = await s.getState().editTasks([{ taskId: 'call', date: TOMORROW }]);
    expect(dates().call).toBe(TOMORROW);
    expect(back).toEqual([{ taskId: 'call', date: null }]);
    await s.getState().editTasks(back);
    expect(dates().call).toBe(TODAY);
  });

  it("a Task object's date property moves; one with no date property, or gone, is skipped", async () => {
    const { s, dates } = await setup();
    const type = async (name: string, dated: boolean) => {
      const id = await s.getState().createType({ name });
      await s.getState().updateType(id, { properties: [{ id: `${name}-done`, name: 'Done', kind: 'checkbox' }, ...(dated ? [{ id: `${name}-due`, name: 'Due', kind: 'date' as const }] : [])] });
      const task = await s.getState().createObjectTitled(`A ${name}`, id);
      await s.getState().setPropertyValue(task, `${name}-done`, 'open');
      return task;
    };
    const dated = `obj:${await type('Task', true)}`;
    const undated = `obj:${await type('Chore', false)}`;
    await s.getState().setPropertyValue(dated.slice(4), 'Task-due', TODAY);
    await s.getState().loadTasks();
    const { back } = await s.getState().editTasks([{ taskId: dated, date: TOMORROW }, { taskId: undated, date: TOMORROW }, { taskId: 'gone', date: TOMORROW }]);
    expect(dates()[dated]).toBe(TOMORROW);
    expect(back).toEqual([{ taskId: dated, property: { defId: 'Task-due', value: TODAY } }]);
    expect(s.getState().error).toBeNull();
  });
});
