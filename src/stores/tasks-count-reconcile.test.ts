/**
 * The number beside Tasks counts what is open for today, over the same to-dos the seeded `tasks` collection lists (it
 * returns all of them, done ones too, for the agenda's Done section).
 */
import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import type { ProseMirrorJSON } from '../types/domain';
import { BUILTIN_COLLECTIONS } from '../lib/collections/collectionSeeds';
import { runCollection } from '../lib/collections/engine';
import { taskItemsToRows } from '../lib/collections/blockSource';
import { todayTaskCount } from '../lib/tasks/count';
import { todayIso } from '../lib/date/day';
import type { BlockRow, EngineData } from '../lib/collections/types';
import type { TaskItem } from '../lib/tasks/types';

function todoDoc(taskId: string, text: string, checked = false): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { id: taskId, checked },
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
          },
        ],
      },
    ],
  };
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, repos, pageTypeId };
}

/** Run the seeded Tasks collection over the live TaskItem rows (mirrors CollectionDefView). */
function queryTaskRows(tasks: TaskItem[]) {
  const tasksDef = BUILTIN_COLLECTIONS.find((c) => c.id === 'tasks')!;
  const data: EngineData = { objects: [], blocks: taskItemsToRows(tasks), tagsByObject: new Map() };
  return runCollection(tasksDef.source, tasksDef.filter, [], data, todayIso());
}

describe('the number beside Tasks', () => {
  it('counts to-dos and task objects for today, not the rest of what is open', async () => {
    const { s, repos, pageTypeId } = await setup();

    // Custom type with a checkbox property → object-tasks
    const projTypeId = await s.getState().createType({ name: 'Project' });
    await s.getState().updateType(projTypeId, {
      properties: [{ id: 'done-status', name: 'Done', kind: 'checkbox' }],
    });
    await s.getState().loadObjectTypes();

    // object-task: open (counts)
    const openObj = await s.getState().createObject(projTypeId);
    await s.getState().setPropertyValue(openObj, 'done-status', 'open');
    // object-task: doing (counts)
    const doingObj = await s.getState().createObject(projTypeId);
    await s.getState().setPropertyValue(doingObj, 'done-status', 'doing');
    // object-task: done (does NOT count)
    const doneObj = await s.getState().createObject(projTypeId);
    await s.getState().setPropertyValue(doneObj, 'done-status', 'done');
    // object with checkbox UNSET (not a task — must not count)
    await s.getState().createObject(projTypeId);

    // doc-todo: open (counts)
    const docOpen = await s.getState().createObject(pageTypeId);
    await repos.objectDocs.save(docOpen, todoDoc('doc-open', 'open todo'));
    // doc-todo: done (does NOT count)
    const docDone = await s.getState().createObject(pageTypeId);
    await repos.objectDocs.save(docDone, todoDoc('doc-done', 'done todo', true));

    await s.getState().loadObjects();
    await s.getState().loadTasks();

    const tasks = s.getState().tasks;
    const rows = queryTaskRows(tasks) as BlockRow[];
    const openRows = rows.filter((r) => r.state !== 'done');

    expect(rows).toHaveLength(5);
    expect(openRows).toHaveLength(3);
    expect(todayTaskCount(tasks, todayIso())).toBe(0);
    await s.getState().setTaskDue([{ taskId: 'doc-open', date: todayIso() }, { taskId: 'doc-done', date: todayIso() }]);
    expect(todayTaskCount(s.getState().tasks, todayIso())).toBe(1);
  });

  it('is nothing when all is done', async () => {
    const { s, repos, pageTypeId } = await setup();
    const docDone = await s.getState().createObject(pageTypeId);
    await repos.objectDocs.save(docDone, todoDoc('only-done', 'done', true));
    await s.getState().loadObjects();
    await s.getState().loadTasks();

    const tasks = s.getState().tasks;
    const rows = queryTaskRows(tasks) as BlockRow[];
    // The done todo still reaches the view (Done section) but not the badge.
    expect(rows).toHaveLength(1);
    expect(todayTaskCount(tasks, todayIso())).toBe(0);
  });
});
