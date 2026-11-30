/**
 * Tests for Task 2: object-task derivation, cycleTodo obj: path, unified open count.
 *
 * Object-tasks: objects whose type has a checkbox PropertyDef AND whose value
 * for that def is SET (raw !== undefined/null) contribute a task row with
 * kind='object' and taskId='obj:'+objectId.
 */
import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import type { ProseMirrorJSON } from '../types/domain';

function todoDoc(taskId: string, text: string): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { id: taskId, checked: false },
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

async function setupWithCheckboxType() {
  const { s, repos, pageTypeId } = await setup();

  // Create a custom type with a checkbox property
  const customTypeId = await s.getState().createType({ name: 'Project' });
  await s.getState().updateType(customTypeId, {
    properties: [
      { id: 'done-status', name: 'Done', kind: 'checkbox' },
    ],
  });
  await s.getState().loadObjectTypes();

  return { s, repos, pageTypeId, customTypeId };
}

describe('object-tasks derivation', () => {
  it('object with a checkbox property value SET contributes one object-task row', async () => {
    const { s, customTypeId } = await setupWithCheckboxType();

    const objectId = await s.getState().createObject(customTypeId);
    await s.getState().renameObject(objectId, 'My Project');
    // Set checkbox property to 'doing' (explicitly SET)
    await s.getState().setPropertyValue(objectId, 'done-status', 'doing');

    await s.getState().loadTasks();
    const objTask = s.getState().tasks.find((t) => t.taskId === 'obj:' + objectId);
    expect(objTask).toBeDefined();
    expect(objTask!.kind).toBe('object');
    expect(objTask!.objectId).toBe(objectId);
    expect(objTask!.state).toBe('doing');
    expect(objTask!.text).toBe('My Project');
    expect(objTask!.sourceTitle).toBe('My Project');
    expect(objTask!.sourceTypeId).toBe(customTypeId);
  });

  it('object with checkbox property in "open" state IS included (open is a set value)', async () => {
    const { s, customTypeId } = await setupWithCheckboxType();

    const objectId = await s.getState().createObject(customTypeId);
    await s.getState().renameObject(objectId, 'Open Item');
    await s.getState().setPropertyValue(objectId, 'done-status', 'open');

    await s.getState().loadTasks();
    const objTask = s.getState().tasks.find((t) => t.taskId === 'obj:' + objectId);
    expect(objTask).toBeDefined();
    expect(objTask!.state).toBe('open');
  });

  it('object with checkbox property UNSET does NOT contribute a task row', async () => {
    const { s, customTypeId } = await setupWithCheckboxType();

    const objectId = await s.getState().createObject(customTypeId);
    // Do NOT set any property value — checkbox is unset

    await s.getState().loadTasks();
    const objTask = s.getState().tasks.find((t) => t.taskId === 'obj:' + objectId);
    expect(objTask).toBeUndefined();
  });

  it('object type with no checkbox property does not produce object-tasks', async () => {
    const { s, pageTypeId } = await setup();

    const objectId = await s.getState().createObject(pageTypeId);

    await s.getState().loadTasks();
    const objTask = s.getState().tasks.find((t) => t.taskId === 'obj:' + objectId);
    expect(objTask).toBeUndefined();
  });

  it('object-task date = first date property value when set', async () => {
    const { s, customTypeId } = await setupWithCheckboxType();

    // Add a date property to the type
    await s.getState().updateType(customTypeId, {
      properties: [
        { id: 'done-status', name: 'Done', kind: 'checkbox' },
        { id: 'due', name: 'Due', kind: 'date' },
      ],
    });
    await s.getState().loadObjectTypes();

    const objectId = await s.getState().createObject(customTypeId);
    await s.getState().setPropertyValue(objectId, 'done-status', 'open');
    await s.getState().setPropertyValue(objectId, 'due', '2026-06-20');

    await s.getState().loadTasks();
    const objTask = s.getState().tasks.find((t) => t.taskId === 'obj:' + objectId);
    expect(objTask).toBeDefined();
    expect(objTask!.date).toBe('2026-06-20');
  });

  it('object-task date = null when no date property is set', async () => {
    const { s, customTypeId } = await setupWithCheckboxType();

    const objectId = await s.getState().createObject(customTypeId);
    await s.getState().setPropertyValue(objectId, 'done-status', 'open');

    await s.getState().loadTasks();
    const objTask = s.getState().tasks.find((t) => t.taskId === 'obj:' + objectId);
    expect(objTask).toBeDefined();
    expect(objTask!.date).toBeNull();
  });

  it('doc-todo tasks gain kind="todo" and sourceTitle/sourceTypeId from the object', async () => {
    const { s, repos, pageTypeId } = await setup();

    const oid = await s.getState().createObject(pageTypeId);
    await s.getState().renameObject(oid, 'Doc Source');
    await repos.objectDocs.save(oid, todoDoc('doc-t1', 'do the thing'));
    await s.getState().loadTasks();

    const docTask = s.getState().tasks.find((t) => t.taskId === 'doc-t1');
    expect(docTask).toBeDefined();
    expect(docTask!.kind).toBe('todo');
    expect(docTask!.sourceTitle).toBe('Doc Source');
    expect(docTask!.sourceTypeId).toBe(pageTypeId);
  });
});

describe('cycleTodo with object-tasks', () => {
  it('cycling an obj: task advances the checkbox property via setPropertyValue', async () => {
    const { s, customTypeId } = await setupWithCheckboxType();

    const objectId = await s.getState().createObject(customTypeId);
    await s.getState().renameObject(objectId, 'Cycle Test');
    await s.getState().setPropertyValue(objectId, 'done-status', 'open');

    await s.getState().loadTasks();
    const taskId = 'obj:' + objectId;
    expect(s.getState().tasks.find((t) => t.taskId === taskId)!.state).toBe('open');

    // open → doing
    await s.getState().cycleTodo(taskId);
    expect(s.getState().tasks.find((t) => t.taskId === taskId)!.state).toBe('doing');

    // doing → done
    await s.getState().cycleTodo(taskId);
    expect(s.getState().tasks.find((t) => t.taskId === taskId)!.state).toBe('done');

    // done → open
    await s.getState().cycleTodo(taskId);
    expect(s.getState().tasks.find((t) => t.taskId === taskId)!.state).toBe('open');
  });

  it('cycling a doc-task (no obj: prefix) still uses the existing doc path', async () => {
    const { s, repos, pageTypeId } = await setup();

    const oid = await s.getState().createObject(pageTypeId);
    await repos.objectDocs.save(oid, todoDoc('doc-cycle', 'cycle me'));
    await s.getState().loadTasks();

    expect(s.getState().tasks.find((t) => t.taskId === 'doc-cycle')!.state).toBe('open');

    await s.getState().cycleTodo('doc-cycle');
    expect(s.getState().tasks.find((t) => t.taskId === 'doc-cycle')!.state).toBe('doing');
  });
});

describe('unified open count', () => {
  it('open count = doc-todos (not done) + object-tasks (not done) combined', async () => {
    const { s, repos, customTypeId, pageTypeId } = await setupWithCheckboxType();

    // Object-task: open
    const objId = await s.getState().createObject(customTypeId);
    await s.getState().setPropertyValue(objId, 'done-status', 'open');

    // Object-task: done (should NOT count)
    const doneObjId = await s.getState().createObject(customTypeId);
    await s.getState().setPropertyValue(doneObjId, 'done-status', 'done');

    // Doc-todo: open
    const docObjId = await s.getState().createObject(pageTypeId);
    await repos.objectDocs.save(docObjId, todoDoc('doc-open', 'open todo'));

    await s.getState().loadTasks();
    const openCount = s.getState().tasks.filter((t) => t.state !== 'done').length;
    // 1 open object-task + 1 open doc-todo = 2
    expect(openCount).toBe(2);
  });
});
