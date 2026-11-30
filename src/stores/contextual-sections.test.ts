import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { SELF } from '../lib/collections/selfFilter';
import type { SourceDef, FilterTree } from '../lib/collections/types';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  return { store, repos, pageTypeId };
}

/** Author an owner-scoped (contextual) collection def — the F6c-2b replacement for createQuery. */
async function makeContextualDef(
  store: ReturnType<typeof createWorkspaceStore>,
  name: string, ownerTypeId: string, source: SourceDef, filter: FilterTree,
) {
  const id = await store.getState().createCollectionDef(name, ownerTypeId);
  await store.getState().updateCollectionDef(id, { source, filter });
  return id;
}

describe('store: contextualSections', () => {
  it('populates contextualSections after selecting an object whose type has a matching owned query', async () => {
    const { store, repos } = await setup();

    // Create a Project type (the owner type)
    const projectTypeId = await store.getState().createType({ name: 'ProjectCS' });
    await store.getState().loadObjectTypes();

    // Create a Task type with an `object` prop `project`
    const taskTypeId = await store.getState().createType({ name: 'TaskCS' });
    await store.getState().updateType(taskTypeId, {
      properties: [{ id: 'project', name: 'Project', kind: 'object' }],
    });
    await store.getState().loadObjectTypes();

    // Contextual collection owned by ProjectCS: "Tasks where project contains $self"
    await makeContextualDef(
      store, 'Tasks', projectTypeId,
      { entity: 'object', typeIds: [taskTypeId] },
      { id: '', op: 'and', rules: [{ id: '', prop: 'project', cmp: 'has', value: SELF }] },
    );

    // Create a Project object
    const projObj = await repos.objects.create({ typeId: projectTypeId, title: 'My Project' });
    await store.getState().loadObjects();

    // Create two Task objects — one linked to the project, one not
    const linkedTask = await repos.objects.create({ typeId: taskTypeId, title: 'Linked task' });
    await repos.objects.create({ typeId: taskTypeId, title: 'Unlinked task' });
    await store.getState().loadObjects();

    // Wire the linked task's `project` property to projObj via store (syncs relations too)
    await store.getState().setPropertyValue(linkedTask.id, 'project', [projObj.id]);
    await store.getState().loadObjects();

    // Fetch contextual sections for the project object
    const secs = await store.getState().getContextualSections(projObj.id);
    expect(secs).toHaveLength(1);
    expect(secs[0].name).toBe('Tasks');
    expect(secs[0].results.map((o) => o.title)).toEqual(['Linked task']);
  });

  it('returns empty sections when the type has no owned queries', async () => {
    const { store, repos, pageTypeId } = await setup();

    // Page type has no owned queries
    const obj = await repos.objects.create({ typeId: pageTypeId, title: 'Plain Page' });
    await store.getState().loadObjects();

    const secs = await store.getState().getContextualSections(obj.id);
    expect(secs).toEqual([]);
  });

  it('populates contextualSections for a daily note that has owned queries', async () => {
    const { store } = await setup();

    // Contextual collection owned by the daily note type (empty filter → always matches)
    const dailyTypeId = store.getState().dailyNoteTypeId!;
    await makeContextualDef(
      store, 'Daily Tasks', dailyTypeId,
      { entity: 'object', typeIds: [dailyTypeId] },
      { id: '', op: 'and', rules: [] },
    );

    // Create a daily note object for a specific date
    const dailyId = await store.getState().createDatedObject(dailyTypeId, '2026-06-09');
    await store.getState().loadObjects();

    const secs = await store.getState().getContextualSections(dailyId);
    expect(secs).toHaveLength(1);
    expect(secs[0].name).toBe('Daily Tasks');
  });

  it('returns empty sections for a deleted object', async () => {
    const { store, repos, pageTypeId } = await setup();

    const obj = await repos.objects.create({ typeId: pageTypeId, title: 'Solo' });
    await store.getState().loadObjects();

    // Verify sections before deletion (no owned queries for Page type → empty)
    const secsBefore = await store.getState().getContextualSections(obj.id);
    expect(secsBefore).toEqual([]);

    // Delete the object — subsequent lookup returns empty
    await store.getState().deleteObject(obj.id);
    await store.getState().loadObjects();

    const secsAfter = await store.getState().getContextualSections(obj.id);
    expect(secsAfter).toEqual([]);
  });
});
