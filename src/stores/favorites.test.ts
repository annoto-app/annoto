import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { favoritesOf } from '../lib/favorites/favorites';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, repos, db, pageTypeId };
}

const favoriteIds = (s: Awaited<ReturnType<typeof setup>>['s']) => favoritesOf(s.getState().objects).map((o) => o.id);

describe('favorites', () => {
  it('stars an object, keeps it in the database, and unstars it', async () => {
    const { s, repos, pageTypeId } = await setup();
    const id = await s.getState().createObject(pageTypeId, 'Plan');

    await s.getState().toggleFavorite(id);
    expect(favoriteIds(s)).toEqual([id]);
    expect((await repos.objects.findById(id))?.favoritePosition).toBe(1);

    await s.getState().toggleFavorite(id);
    expect(favoriteIds(s)).toEqual([]);
    expect((await repos.objects.findById(id))?.favoritePosition).toBeNull();
  });

  it('adds new favorites at the end of the list', async () => {
    const { s, pageTypeId } = await setup();
    const a = await s.getState().createObject(pageTypeId, 'A');
    const b = await s.getState().createObject(pageTypeId, 'B');
    await s.getState().toggleFavorite(b);
    await s.getState().toggleFavorite(a);
    expect(favoriteIds(s)).toEqual([b, a]);
  });

  it('starring is not an edit: the object keeps its updated time', async () => {
    const { s, repos, pageTypeId } = await setup();
    const id = await s.getState().createObject(pageTypeId, 'Plan');
    const before = (await repos.objects.findById(id))!.updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await s.getState().toggleFavorite(id);
    expect((await repos.objects.findById(id))!.updatedAt).toBe(before);
  });

  it('reorders favorites and the order survives a reload', async () => {
    const { s, repos, pageTypeId } = await setup();
    const ids = [];
    for (const t of ['A', 'B', 'C']) {
      const id = await s.getState().createObject(pageTypeId, t);
      await s.getState().toggleFavorite(id);
      ids.push(id);
    }
    const [a, b, c] = ids;
    await s.getState().moveFavorite(c, 0);
    expect(favoriteIds(s)).toEqual([c, a, b]);

    const fresh = createWorkspaceStore(repos, (await repos.objectTypes.findAll())[0].id);
    await fresh.getState().loadObjects();
    expect(favoritesOf(fresh.getState().objects).map((o) => o.id)).toEqual([c, a, b]);
  });

  it('a deleted object leaves the favorites', async () => {
    const { s, pageTypeId } = await setup();
    const id = await s.getState().createObject(pageTypeId, 'Gone');
    await s.getState().toggleFavorite(id);
    await s.getState().deleteObject(id);
    expect(favoriteIds(s)).toEqual([]);
  });

  it('the favorite column is a nullable column on objects, so it syncs as an additive change', async () => {
    const { db } = await setup();
    const cols = await db.select<{ name: string; notnull: number; type: string }>(`PRAGMA table_info(objects)`);
    expect(cols.find((c) => c.name === 'favorite_position')).toMatchObject({ type: 'REAL', notnull: 0 });
  });
});
