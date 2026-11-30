/**
 * #37 — Open-task count must equal the open subset of the Tasks collection query.
 *
 * The Tasks badge (Sidebar/Home) counts open + doing. The seeded `tasks`
 * collection_def (block source, no state rule since #63) returns ALL todos so
 * surfaces can group done ones (agenda Done section, board Done column) — so
 * the badge reconciles against the query's non-done rows. Both derive from the
 * same `tasks` TaskItem set via `openTaskCount`.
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
import { openTaskCount } from '../lib/tasks/count';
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

describe('#37 — open-task count == Tasks query result length', () => {
  it('matches for a mixed set of doc-todos and object-tasks', async () => {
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
    const count = openTaskCount(tasks);
    const rows = queryTaskRows(tasks) as BlockRow[];
    const openRows = rows.filter((r) => r.state !== 'done');

    // Query returns everything incl. done (5); badge counts open+doing only:
    // 2 object-tasks (open, doing) + 1 doc-todo (open) = 3
    expect(rows).toHaveLength(5);
    expect(openRows).toHaveLength(3);
    expect(count).toBe(openRows.length);
  });

  it('matches when there are no open tasks', async () => {
    const { s, repos, pageTypeId } = await setup();
    const docDone = await s.getState().createObject(pageTypeId);
    await repos.objectDocs.save(docDone, todoDoc('only-done', 'done', true));
    await s.getState().loadObjects();
    await s.getState().loadTasks();

    const tasks = s.getState().tasks;
    const rows = queryTaskRows(tasks) as BlockRow[];
    // The done todo still reaches the view (Done section) but not the badge.
    expect(rows).toHaveLength(1);
    expect(openTaskCount(tasks)).toBe(rows.filter((r) => r.state !== 'done').length);
    expect(openTaskCount(tasks)).toBe(0);
  });
});
