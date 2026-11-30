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
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjects();
  await store.getState().loadObjectTypes();
  return { store };
}

describe('habit check-in store actions', () => {
  it('checks and unchecks a habit for a day', async () => {
    const { store } = await setup();
    await store.getState().setHabitCheckin('2026-09-23', 'j', true);
    expect(store.getState().habitCheckins.has('2026-09-23:j')).toBe(true);
    await store.getState().setHabitCheckin('2026-09-23', 'j', false);
    expect(store.getState().habitCheckins.has('2026-09-23:j')).toBe(false);
  });

  it('never creates a daily note', async () => {
    const { store } = await setup();
    const before = store.getState().objects.length;
    await store.getState().setHabitCheckin('2026-09-23', 'j', true);
    await store.getState().loadObjects();
    expect(store.getState().objects.length).toBe(before);
  });
});
