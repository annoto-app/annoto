import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import type { ProseMirrorJSON } from '../types/domain';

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

/** Build a doc with a todo that has an explicit dueDate inline atom. */
function todoDocWithDueDate(taskId: string, text: string, dateIso: string): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { id: taskId, checked: false },
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text },
                  { type: 'dueDate', attrs: { date: dateIso, label: 'Jun 20' } },
                ],
              },
            ],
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
  const objectId = await s.getState().createObject(pageTypeId);
  await repos.objectDocs.save(objectId, todoDoc('task-1', 'ship'));
  return { s, repos, objectId };
}

describe('tasks store', () => {
  it('checking a repeating to-do from a task list adds the next one, unchecking takes it back', async () => {
    const { s, repos, objectId } = await setup();
    const rule = 'FREQ=DAILY;INTERVAL=2';
    const doc = todoDocWithDueDate('task-1', 'Stretch ', '2030-01-01');
    const pill = doc.content![0].content![0].content![0].content![1];
    pill.attrs = { date: '2030-01-01', label: rule, repeat: rule };
    await repos.objectDocs.save(objectId, doc);
    await s.getState().loadTasks();
    expect(s.getState().tasks[0].repeat).toBe(rule);

    await s.getState().setTaskState('task-1', 'done');
    expect(s.getState().tasks.map((t) => [t.state, t.date, t.repeat ?? null])).toEqual([
      ['done', '2030-01-01', null],
      ['open', '2030-01-03', rule],
    ]);

    await s.getState().setTaskState('task-1', 'open');
    expect(s.getState().tasks.map((t) => [t.state, t.date, t.repeat ?? null])).toEqual([['open', '2030-01-01', rule]]);
  });

  it('loadTasks aggregates todos as {taskId,text,state}', async () => {
    const { s } = await setup();
    await s.getState().loadTasks();
    expect(s.getState().tasks.length).toBe(1);
    expect(s.getState().tasks[0].taskId).toBe('task-1');
    expect(s.getState().tasks[0].text).toContain('ship');
    expect(s.getState().tasks[0].state).toBe('open');
  });

  it('cycleTodo advances open → doing → done → open and persists', async () => {
    const { s, repos, objectId } = await setup();
    await s.getState().loadTasks();
    // open → doing
    await s.getState().cycleTodo('task-1');
    expect(s.getState().tasks[0].state).toBe('doing');
    // doing: checked should be false (only done sets checked)
    {
      const doc = await repos.objectDocs.get(objectId);
      expect(doc?.content?.[0].content?.[0].attrs?.checked).toBe(false);
    }
    // doing → done
    await s.getState().cycleTodo('task-1');
    expect(s.getState().tasks[0].state).toBe('done');
    {
      const doc = await repos.objectDocs.get(objectId);
      expect(doc?.content?.[0].content?.[0].attrs?.checked).toBe(true);
    }
    // done → open
    await s.getState().cycleTodo('task-1');
    expect(s.getState().tasks[0].state).toBe('open');
    {
      const doc = await repos.objectDocs.get(objectId);
      expect(doc?.content?.[0].content?.[0].attrs?.checked).toBe(false);
    }
  });

  it('setTaskState jumps straight to a state (board drag) and persists it', async () => {
    const { s, repos, objectId } = await setup();
    await s.getState().loadTasks();
    await s.getState().setTaskState('task-1', 'done');
    expect(s.getState().tasks[0].state).toBe('done');
    expect((await repos.objectDocs.get(objectId))?.content?.[0].content?.[0].attrs?.checked).toBe(true);
    await s.getState().setTaskState('task-1', 'doing');
    expect(s.getState().tasks[0].state).toBe('doing');
    expect((await repos.objectDocs.get(objectId))?.content?.[0].content?.[0].attrs?.checked).toBe(false);
  });

  it('cycleTodo works when the object is not active (cross-object toggle)', async () => {
    const { s } = await setup();
    await s.getState().loadTasks();
    await s.getState().cycleTodo('task-1');
    expect(s.getState().tasks.find((t) => t.taskId === 'task-1')!.state).toBe('doing');
  });

  it('open task count treats doing as open (not done)', async () => {
    const { s } = await setup();
    await s.getState().loadTasks();
    // Initially open → counts as open
    expect(s.getState().tasks.filter((t) => t.state !== 'done').length).toBe(1);
    // Advance to doing → still open
    await s.getState().cycleTodo('task-1');
    expect(s.getState().tasks[0].state).toBe('doing');
    expect(s.getState().tasks.filter((t) => t.state !== 'done').length).toBe(1);
    // Advance to done → no longer open
    await s.getState().cycleTodo('task-1');
    expect(s.getState().tasks.filter((t) => t.state !== 'done').length).toBe(0);
  });

  // ── Effective date derivation ──────────────────────────────────────────────

  it('task date = explicit dueDate node when present', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const s = createWorkspaceStore(repos, pageTypeId);
    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    const objectId = await s.getState().createObject(pageTypeId);
    await repos.objectDocs.save(objectId, todoDocWithDueDate('td-explicit', 'finish report', '2026-06-20'));
    await s.getState().loadTasks();
    const task = s.getState().tasks.find((t) => t.taskId === 'td-explicit')!;
    expect(task.date).toBe('2026-06-20');
  });

  it('task date inherits the containing daily note ISO title', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    const s = createWorkspaceStore(repos, pageTypeId);
    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    // Create a daily note object with an ISO title (title-based date inference requires the ISO title)
    const daily = await repos.objects.create({ typeId: dailyTypeId, title: '2026-06-15' });
    await s.getState().loadObjects();
    // Save a plain todo (no explicit dueDate) into that daily
    await repos.objectDocs.save(daily.id, todoDoc('td-daily', 'review PR'));
    await s.getState().loadTasks();
    const task = s.getState().tasks.find((t) => t.taskId === 'td-daily')!;
    expect(task.date).toBe('2026-06-15');
  });

  it('task date null for a plain page todo with no dueDate', async () => {
    const { s } = await setup();
    await s.getState().loadTasks();
    const task = s.getState().tasks.find((t) => t.taskId === 'task-1')!;
    expect(task.date).toBeNull();
  });
});
