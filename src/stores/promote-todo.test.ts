/**
 * Tests for store.promoteTodo:
 *  - creates an object from a todo, carrying title/state/date
 *  - replaces the taskItem with an objectEmbed in the active doc
 *  - backlinks: the new object is linked from the host
 *  - tasks state updated: todo row gone, object-task row present
 *  - docVersion incremented
 *  - type lacking checkbox def → object still created, no state carried
 *  - missing taskId → no-op
 */
import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import type { ProseMirrorJSON } from '../types/domain';
import { extractTodos } from '../lib/editor/doc';

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

/** Build a doc with a single taskItem (optionally with a dueDate node). */
function todoDoc(
  taskId: string,
  text: string,
  opts: { state?: string; dueDate?: string } = {},
): ProseMirrorJSON {
  const paraContent: ProseMirrorJSON['content'] = [{ type: 'text', text }];
  if (opts.dueDate) {
    paraContent.push({ type: 'dueDate', attrs: { date: opts.dueDate } });
  }
  return {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: {
              id: taskId,
              checked: opts.state === 'done',
              state: opts.state ?? 'open',
            },
            content: [{ type: 'paragraph', content: paraContent }],
          },
        ],
      },
    ],
  };
}

function containsTaskItem(doc: ProseMirrorJSON, taskId: string): boolean {
  const found = extractTodos(doc);
  return found.some((t) => t.taskId === taskId);
}

function containsObjectEmbed(doc: ProseMirrorJSON, objectId: string): boolean {
  const walk = (node: ProseMirrorJSON): boolean => {
    if (node.type === 'objectEmbed' && node.attrs?.objectId === objectId) return true;
    return (node.content ?? []).some(walk);
  };
  return walk(doc);
}

// ──────────────────────────────────────────────────────────────────────────────
// Setup helpers
// ──────────────────────────────────────────────────────────────────────────────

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

/** Set up a custom type with checkbox + date properties (mirrors object-tasks.test.ts). */
async function setupWithCheckboxDateType() {
  const { s, repos, pageTypeId } = await setup();

  const customTypeId = await s.getState().createType({ name: 'Task' });
  await s.getState().updateType(customTypeId, {
    properties: [
      { id: 'status', name: 'Status', kind: 'checkbox' },
      { id: 'due', name: 'Due', kind: 'date' },
    ],
  });
  await s.getState().loadObjectTypes();

  return { s, repos, pageTypeId, customTypeId };
}

/** Set up a custom type with a status-LABEL + date property (mirrors label-tasks.test.ts). */
async function setupWithLabelDateType(choices: string[] = ['Todo', 'Doing', 'Done']) {
  const { s, repos, pageTypeId } = await setup();

  const customTypeId = await s.getState().createType({ name: 'Task' });
  await s.getState().updateType(customTypeId, {
    properties: [
      { id: 'status', name: 'Status', kind: 'label', choices },
      { id: 'deadline', name: 'Deadline', kind: 'date' },
    ],
  });
  await s.getState().loadObjectTypes();

  return { s, repos, pageTypeId, customTypeId };
}

// ──────────────────────────────────────────────────────────────────────────────
// Tests
// ──────────────────────────────────────────────────────────────────────────────

describe('promoteTodo', () => {
  it('creates object with title/state/date, replaces taskItem with embed, backlink exists, tasks updated, docVersion incremented', async () => {
    const { s, repos, customTypeId } = await setupWithCheckboxDateType();

    // Create the host object and save a doc with a todo
    const hostId = await s.getState().createObject(s.getState().pageTypeId);
    const TASK_ID = 'promo-t1';
    const doc = todoDoc(TASK_ID, 'Call venue', { state: 'doing', dueDate: '2026-06-20' });
    await s.getState().saveDoc(hostId, doc);
    await s.getState().loadTasks();

    // Precondition: todo row exists
    expect(s.getState().tasks.find((t) => t.taskId === TASK_ID)).toBeDefined();
    const versionBefore = s.getState().catalogVersion;

    // Act
    await s.getState().promoteTodo(TASK_ID, customTypeId);

    // 1. A new object was created with the correct title
    const allObjects = await repos.objects.findAll();
    const promoted = allObjects.find((o) => o.typeId === customTypeId && o.title === 'Call venue');
    expect(promoted).toBeDefined();

    // 2. Checkbox property carries the state ('doing')
    expect(promoted!.properties?.['status']).toBe('doing');

    // 3. Date property carries the due date
    expect(promoted!.properties?.['due']).toBe('2026-06-20');

    // 4. Host doc: taskItem gone, objectEmbed present
    const updatedDoc = await repos.objectDocs.get(hostId);
    expect(updatedDoc).toBeDefined();
    expect(containsTaskItem(updatedDoc!, TASK_ID)).toBe(false);
    expect(containsObjectEmbed(updatedDoc!, promoted!.id)).toBe(true);

    // 5. Backlink: the new object is linked from the host
    const backlinks = await repos.links.findBacklinks(promoted!.id);
    expect(backlinks.some((b) => b.sourceObjectId === hostId)).toBe(true);

    // 6. Tasks state: todo row gone
    expect(s.getState().tasks.find((t) => t.taskId === TASK_ID)).toBeUndefined();

    // 7. Tasks state: object-task row present for promoted object
    const objTask = s.getState().tasks.find((t) => t.taskId === 'obj:' + promoted!.id);
    expect(objTask).toBeDefined();
    expect(objTask!.kind).toBe('object');
    expect(objTask!.state).toBe('doing');

    // 8. catalogVersion incremented (guard bumps on each guarded call; just verify it advanced)
    expect(s.getState().catalogVersion).toBeGreaterThan(versionBefore);
  });

  it('type lacking a checkbox def still creates the object but does not carry state', async () => {
    const { s, repos, pageTypeId } = await setup();

    // Create a simple type with NO checkbox
    const simpleTypeId = await s.getState().createType({ name: 'Note' });
    await s.getState().updateType(simpleTypeId, { properties: [] });
    await s.getState().loadObjectTypes();

    const hostId = await s.getState().createObject(pageTypeId);
    const TASK_ID = 'promo-simple';
    const doc = todoDoc(TASK_ID, 'Write summary', { state: 'doing' });
    await s.getState().saveDoc(hostId, doc);

    await s.getState().promoteTodo(TASK_ID, simpleTypeId);

    const allObjects = await repos.objects.findAll();
    const promoted = allObjects.find((o) => o.typeId === simpleTypeId && o.title === 'Write summary');
    expect(promoted).toBeDefined();
    // No checkbox def — no checkbox property carried
    expect(promoted!.properties?.['status']).toBeUndefined();
  });

  it('promoting a doing todo into a status-label type carries the state to the label', async () => {
    const { s, repos, customTypeId } = await setupWithLabelDateType();

    const hostId = await s.getState().createObject(s.getState().pageTypeId);
    const TASK_ID = 'promo-label-doing';
    const doc = todoDoc(TASK_ID, 'Draft agenda', { state: 'doing' });
    await s.getState().saveDoc(hostId, doc);

    await s.getState().promoteTodo(TASK_ID, customTypeId);

    const allObjects = await repos.objects.findAll();
    const created = allObjects.find((o) => o.typeId === customTypeId && o.title === 'Draft agenda');
    expect(created).toBeDefined();
    expect(created!.properties?.status).toBe('Doing');
  });

  it('doing falls back to the open choice when the label has no Doing', async () => {
    const { s, repos, pageTypeId, customTypeId } = await setupWithLabelDateType(['Todo', 'Done']);

    const hostId = await s.getState().createObject(pageTypeId);
    const TASK_ID = 'promo-label-no-doing';
    const doc = todoDoc(TASK_ID, 'Follow up', { state: 'doing' });
    await s.getState().saveDoc(hostId, doc);

    await s.getState().promoteTodo(TASK_ID, customTypeId);

    const allObjects = await repos.objects.findAll();
    const created = allObjects.find((o) => o.typeId === customTypeId && o.title === 'Follow up');
    expect(created).toBeDefined();
    expect(created!.properties?.status).toBe('Todo');
  });

  it('no-op when taskId not found in the active doc', async () => {
    const { s, repos, customTypeId } = await setupWithCheckboxDateType();

    const hostId = await s.getState().createObject(s.getState().pageTypeId);
    const doc = todoDoc('real-task', 'Real task', {});
    await s.getState().saveDoc(hostId, doc);

    const objectCountBefore = (await repos.objects.findAll()).length;

    // Promote with a non-existent taskId
    await s.getState().promoteTodo('non-existent-id', customTypeId);

    // No new object created — that is the no-op guarantee
    const objectCountAfter = (await repos.objects.findAll()).length;
    expect(objectCountAfter).toBe(objectCountBefore);
  });
});
