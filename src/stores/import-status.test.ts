import { describe, expect, it } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { planImport, type ImportSource } from '../lib/import/plan';
import { memorySource } from '../lib/import/memorySource';
import { createWorkspaceStore } from './useWorkspaceStore';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const store = createWorkspaceStore(repos, (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id);
  await store.getState().loadObjectTypes();
  const source: ImportSource = memorySource({ 'Reading list.md': 'Dune' });
  const plan = await planImport(source, store.getState().importWorkspace());
  return { store, repos, source, plan };
}

describe('importing', () => {
  it('is on while the notes are written, and off once they are in', async () => {
    const { store, source, plan } = await setup();
    expect(store.getState().importing).toBe(false);
    const seen: boolean[] = [];
    await store.getState().importNotes(plan, source, 'skip', { onProgress: () => seen.push(store.getState().importing) });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(false);
    expect(store.getState().importing).toBe(false);
  });

  it('is off again after an import that failed', async () => {
    const { store, repos, source, plan } = await setup();
    repos.objects.findAll = async () => { throw new Error('disk full'); };
    await expect(store.getState().importNotes(plan, source, 'skip')).rejects.toThrow('disk full');
    expect(store.getState().importing).toBe(false);
  });
});
