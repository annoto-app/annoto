/**
 * Issue #71 — label-status object-tasks.
 *
 * The (historically seeded, since-demoted) Task type tracks state with a LABEL
 * property (Status: Todo/Doing/Done) + a date (Deadline) — not a checkbox. The
 * task index must recognize such "status label" types so their objects surface
 * in Tasks and in the daily note's Carried over box, and cycleTodo must cycle
 * the label value.
 *
 * A status label = a label def whose choices include (case-insensitively)
 * 'done' AND 'todo'/'open'. Unlike checkbox-tasks, an UNSET status counts as
 * open — the type itself is task-shaped, so every object of it is a task.
 */
import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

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

async function setupWithStatusLabelType(choices: string[] = ['Todo', 'Doing', 'Done']) {
  const { s, repos, pageTypeId } = await setup();
  const taskTypeId = await s.getState().createType({ name: 'Task' });
  await s.getState().updateType(taskTypeId, {
    properties: [
      { id: 'status', name: 'Status', kind: 'label', choices },
      { id: 'deadline', name: 'Deadline', kind: 'date' },
    ],
  });
  await s.getState().loadObjectTypes();
  return { s, repos, pageTypeId, taskTypeId };
}

describe('label-status object-tasks derivation', () => {
  it("status 'Todo' → open object-task with the deadline as date", async () => {
    const { s, taskTypeId } = await setupWithStatusLabelType();
    const objectId = await s.getState().createObject(taskTypeId);
    await s.getState().renameObject(objectId, 'Buy groceries');
    await s.getState().setPropertyValue(objectId, 'status', 'Todo');
    await s.getState().setPropertyValue(objectId, 'deadline', '2026-06-18');

    await s.getState().loadTasks();
    const t = s.getState().tasks.find((x) => x.taskId === 'obj:' + objectId);
    expect(t).toBeDefined();
    expect(t!.kind).toBe('object');
    expect(t!.state).toBe('open');
    expect(t!.date).toBe('2026-06-18');
    expect(t!.text).toBe('Buy groceries');
  });

  it("status 'Doing' → doing; status 'Done' → done (case-insensitive)", async () => {
    const { s, taskTypeId } = await setupWithStatusLabelType();
    const doing = await s.getState().createObject(taskTypeId);
    await s.getState().setPropertyValue(doing, 'status', 'Doing');
    const done = await s.getState().createObject(taskTypeId);
    await s.getState().setPropertyValue(done, 'status', 'Done');

    await s.getState().loadTasks();
    expect(s.getState().tasks.find((x) => x.taskId === 'obj:' + doing)!.state).toBe('doing');
    expect(s.getState().tasks.find((x) => x.taskId === 'obj:' + done)!.state).toBe('done');
  });

  it('UNSET status still contributes an open task (type is task-shaped)', async () => {
    const { s, taskTypeId } = await setupWithStatusLabelType();
    const objectId = await s.getState().createObject(taskTypeId);
    await s.getState().setPropertyValue(objectId, 'deadline', '2026-06-30');

    await s.getState().loadTasks();
    const t = s.getState().tasks.find((x) => x.taskId === 'obj:' + objectId);
    expect(t).toBeDefined();
    expect(t!.state).toBe('open');
    expect(t!.date).toBe('2026-06-30');
  });

  it('a label WITHOUT task-state choices does not make its objects tasks', async () => {
    const { s } = await setup();
    const projectTypeId = await s.getState().createType({ name: 'Project' });
    await s.getState().updateType(projectTypeId, {
      properties: [{ id: 'ptype', name: 'Type', kind: 'label', choices: ['Work', 'Personal'] }],
    });
    await s.getState().loadObjectTypes();
    const objectId = await s.getState().createObject(projectTypeId);
    await s.getState().setPropertyValue(objectId, 'ptype', 'Work');

    await s.getState().loadTasks();
    expect(s.getState().tasks.find((x) => x.taskId === 'obj:' + objectId)).toBeUndefined();
  });

  it('checkbox def wins when a type has both checkbox and status label', async () => {
    const { s } = await setup();
    const typeId = await s.getState().createType({ name: 'Hybrid' });
    await s.getState().updateType(typeId, {
      properties: [
        { id: 'cb', name: 'Done', kind: 'checkbox' },
        { id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] },
      ],
    });
    await s.getState().loadObjectTypes();
    const objectId = await s.getState().createObject(typeId);
    await s.getState().setPropertyValue(objectId, 'cb', 'doing');
    await s.getState().setPropertyValue(objectId, 'status', 'Done');

    await s.getState().loadTasks();
    expect(s.getState().tasks.find((x) => x.taskId === 'obj:' + objectId)!.state).toBe('doing');
  });
});

describe('cycleTodo on label-status object-tasks', () => {
  it('cycles the label value Todo → Doing → Done → Todo, preserving choice casing', async () => {
    const { s, repos, taskTypeId } = await setupWithStatusLabelType();
    const objectId = await s.getState().createObject(taskTypeId);
    await s.getState().setPropertyValue(objectId, 'status', 'Todo');
    await s.getState().loadTasks();
    const taskId = 'obj:' + objectId;

    await s.getState().cycleTodo(taskId);
    expect(s.getState().tasks.find((x) => x.taskId === taskId)!.state).toBe('doing');

    await s.getState().cycleTodo(taskId);
    expect(s.getState().tasks.find((x) => x.taskId === taskId)!.state).toBe('done');

    await s.getState().cycleTodo(taskId);
    expect(s.getState().tasks.find((x) => x.taskId === taskId)!.state).toBe('open');

    // Stored value is the type's own choice string, not an internal state word.
    const obj = (await repos.objects.findAll()).find((o) => o.id === objectId)!;
    expect(obj.properties?.status).toBe('Todo');
  });

  it("choices without a 'Doing' option cycle open straight to done", async () => {
    const { s, repos, taskTypeId } = await setupWithStatusLabelType(['Todo', 'Done']);
    const objectId = await s.getState().createObject(taskTypeId);
    await s.getState().setPropertyValue(objectId, 'status', 'Todo');
    await s.getState().loadTasks();

    await s.getState().cycleTodo('obj:' + objectId);
    expect(s.getState().tasks.find((x) => x.taskId === 'obj:' + objectId)!.state).toBe('done');
    const obj = (await repos.objects.findAll()).find((o) => o.id === objectId)!;
    expect(obj.properties?.status).toBe('Done');
  });

  it('cycleTodo obj: works without loadTasks having run (surfaces call it directly)', async () => {
    const { s, taskTypeId } = await setupWithStatusLabelType();
    const objectId = await s.getState().createObject(taskTypeId);
    await s.getState().setPropertyValue(objectId, 'status', 'Todo');
    // NOTE: no loadTasks() here
    await s.getState().cycleTodo('obj:' + objectId);
    await s.getState().loadTasks();
    expect(s.getState().tasks.find((x) => x.taskId === 'obj:' + objectId)!.state).toBe('doing');
  });
});
