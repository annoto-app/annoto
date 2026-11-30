import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';
import { createTagRepo } from './TagRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const pageTypeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
  const objects = createObjectRepo(db);
  const a = await objects.create({ typeId: pageTypeId, title: 'Alpha' });
  const b = await objects.create({ typeId: pageTypeId, title: 'Beta' });
  return { db, tags: createTagRepo(db), objects, a, b };
}

describe('TagRepo', () => {
  it('findOrCreate creates then dedupes (case/space-insensitive)', async () => {
    const { tags } = await setup();
    const t1 = await tags.findOrCreate('Project');
    const t2 = await tags.findOrCreate('  project ');
    expect(t2.id).toBe(t1.id);
    expect((await tags.listAll()).filter((t) => t.name.toLowerCase() === 'project')).toHaveLength(1);
  });

  it('addTag + tagsForObject; addTag twice is a no-op', async () => {
    const { tags, a } = await setup();
    const t = await tags.findOrCreate('book');
    await tags.addTag(a.id, t.id);
    await tags.addTag(a.id, t.id); // no-op
    const forA = await tags.tagsForObject(a.id);
    expect(forA.map((x) => x.id)).toEqual([t.id]);
  });

  it('removeTag removes the link', async () => {
    const { tags, a } = await setup();
    const t = await tags.findOrCreate('book');
    await tags.addTag(a.id, t.id);
    await tags.removeTag(a.id, t.id);
    expect(await tags.tagsForObject(a.id)).toHaveLength(0);
  });

  it('objectsWithTag returns carrying objects ordered by title', async () => {
    const { tags, a, b } = await setup();
    const t = await tags.findOrCreate('shared');
    await tags.addTag(b.id, t.id);
    await tags.addTag(a.id, t.id);
    const objs = await tags.objectsWithTag(t.id);
    expect(objs.map((o) => o.title)).toEqual(['Alpha', 'Beta']);
  });

  it('allMemberships maps object id -> tag names (bulk)', async () => {
    const { tags, a, b } = await setup();
    const book = await tags.findOrCreate('book');
    const fav = await tags.findOrCreate('fav');
    await tags.addTag(a.id, book.id);
    await tags.addTag(a.id, fav.id);
    await tags.addTag(b.id, fav.id);
    const map = await tags.allMemberships();
    expect([...(map.get(a.id) ?? [])].sort()).toEqual(['book', 'fav']);
    expect(map.get(b.id)).toEqual(['fav']);
    expect(map.has('no-such-object')).toBe(false);
  });

  it('deleting an object cascades its tag links away', async () => {
    const { db, tags, a } = await setup();
    const t = await tags.findOrCreate('x');
    await tags.addTag(a.id, t.id);
    await db.execute('DELETE FROM objects WHERE id = ?', [a.id]);
    expect(await tags.objectsWithTag(t.id)).toHaveLength(0);
  });

  it('deleting a tag cascades its links away', async () => {
    const { db, tags, a } = await setup();
    const t = await tags.findOrCreate('x');
    await tags.addTag(a.id, t.id);
    await db.execute('DELETE FROM tags WHERE id = ?', [t.id]);
    expect(await tags.tagsForObject(a.id)).toHaveLength(0);
  });
});

describe('tag management', () => {
  it('maps color (null by default) and round-trips setColor', async () => {
    const { tags } = await setup();
    const tag = await tags.findOrCreate('reading');
    expect(tag.color).toBeNull();
    await tags.setColor(tag.id, 'teal');
    expect((await tags.listAll()).find((t) => t.id === tag.id)?.color).toBe('teal');
    await tags.setColor(tag.id, null);
    expect((await tags.listAll()).find((t) => t.id === tag.id)?.color).toBeNull();
  });

  it('renames a tag', async () => {
    const { tags } = await setup();
    const tag = await tags.findOrCreate('reading');
    await tags.rename(tag.id, 'Books');
    expect((await tags.listAll()).find((t) => t.id === tag.id)?.name).toBe('Books');
  });

  it('rename trims and rejects empty', async () => {
    const { tags } = await setup();
    const tag = await tags.findOrCreate('reading');
    await expect(tags.rename(tag.id, '   ')).rejects.toThrow();
  });

  it('rename to an existing name (other tag, NOCASE) throws', async () => {
    const { tags } = await setup();
    const a = await tags.findOrCreate('reading');
    await tags.findOrCreate('Books');
    await expect(tags.rename(a.id, 'books')).rejects.toThrow(/already exists/i);
  });

  it('rename to same name with different case succeeds', async () => {
    const { tags } = await setup();
    const a = await tags.findOrCreate('reading');
    await tags.rename(a.id, 'Reading');
    expect((await tags.listAll()).find((t) => t.id === a.id)?.name).toBe('Reading');
  });

  it('remove deletes the tag and its memberships cascade', async () => {
    const { tags, a } = await setup();
    const tag = await tags.findOrCreate('reading');
    await tags.addTag(a.id, tag.id);
    await tags.remove(tag.id);
    expect(await tags.listAll()).toHaveLength(0);
    expect(await tags.tagsForObject(a.id)).toHaveLength(0);
  });

  it('merge repoints memberships, dedupes, and deletes source', async () => {
    const { tags, a: objectA, b: objectB } = await setup();
    const src = await tags.findOrCreate('book');
    const dst = await tags.findOrCreate('reading');
    // objectA tagged ONLY src; objectB tagged BOTH src and dst (dedupe case)
    await tags.addTag(objectA.id, src.id);
    await tags.addTag(objectB.id, src.id);
    await tags.addTag(objectB.id, dst.id);
    await tags.merge(src.id, dst.id);
    const all = await tags.listAll();
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe(dst.id);
    expect((await tags.tagsForObject(objectA.id)).map((t) => t.id)).toEqual([dst.id]);
    expect(await tags.tagsForObject(objectB.id)).toHaveLength(1);
  });

  it('merge into itself throws', async () => {
    const { tags } = await setup();
    const t = await tags.findOrCreate('reading');
    await expect(tags.merge(t.id, t.id)).rejects.toThrow();
  });

  it('rename of a missing tag throws', async () => {
    const { tags } = await setup();
    await expect(tags.rename('nope', 'x')).rejects.toThrow(/not found/i);
  });
});
