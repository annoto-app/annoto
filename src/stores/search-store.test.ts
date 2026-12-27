import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { catchUpSearch } from '../lib/db/searchCatchUp';
import { paragraphDoc } from '../lib/editor/content';

async function store() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, db, repos, pageTypeId };
}

describe('search store', () => {
  it('runSearch finds an object by title after create+rename', async () => {
    const { s } = await store();
    const id = await s.getState().createObject(s.getState().pageTypeId);
    await s.getState().renameObject(id, 'Roadmap');
    await s.getState().runSearch('road');
    expect(s.getState().searchResults.some((h) => h.title === 'Roadmap')).toBe(true);
  });

  it('indexes doc body text via saveDoc', async () => {
    const { s } = await store();
    const id = await s.getState().createObject(s.getState().pageTypeId);
    await s.getState().renameObject(id, 'Note');
    await s.getState().saveDoc(id, paragraphDoc('pricing strategy'));
    await s.getState().runSearch('pricing');
    expect(s.getState().searchResults.length).toBeGreaterThan(0);
  });

  it('deleteObject removes it from search', async () => {
    const { s } = await store();
    const id = await s.getState().createObject(s.getState().pageTypeId);
    await s.getState().renameObject(id, 'Temp');
    await s.getState().deleteObject(id);
    await s.getState().runSearch('Temp');
    expect(s.getState().searchResults.length).toBe(0);
  });

  it('captureToToday appends to today and indexes the captured text for search', async () => {
    const { s } = await store();
    await s.getState().captureToToday('buy milk');
    await s.getState().runSearch('milk');
    expect(s.getState().searchResults.length).toBeGreaterThan(0);
  });

  it('creating a daily note indexes it for search', async () => {
    const { s, db, repos } = await store();
    const dailyTypeId = s.getState().objectTypes.find((t) => t.name === 'Daily Note')!.id;
    // Create a titled daily note and load objects so the store + search index are updated.
    await repos.objects.create({ typeId: dailyTypeId, title: '2026-09-21' });
    await s.getState().loadObjects();
    await s.getState().catchUpSearch(() => catchUpSearch(db));
    await s.getState().runSearch('2026-09-21');
    expect(s.getState().searchResults.length).toBeGreaterThan(0);
  });
});
