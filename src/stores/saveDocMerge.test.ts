// @vitest-environment node
// Plan 3, Task 8: an editor's save merges with a doc a sync wrote since the editor loaded it, never overwrites it.
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import type { ProseMirrorJSON } from '../types/domain';
import { createWorkspaceStore } from './useWorkspaceStore';

const para = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...texts: string[]): ProseMirrorJSON => ({ type: 'doc', content: texts.map(para) });
const texts = (d: ProseMirrorJSON | null) => (d?.content ?? []).map((p) => p.content?.[0]?.text);

async function note(start: ProseMirrorJSON) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId, { deviceId: () => 'mac-1' });
  await store.getState().loadObjects();
  const obj = await repos.objects.create({ typeId: pageTypeId, title: 'Plan' });
  await repos.objectDocs.save(obj.id, start);
  return { db, repos, store, id: obj.id };
}

describe('saveDoc with the doc the editor loaded', () => {
  it('a doc unchanged since the editor loaded it is saved as typed, and no editor reloads', async () => {
    const { repos, store, id } = await note(doc('A', 'B'));
    const before = store.getState().docReplacedVersion;
    await store.getState().saveDoc(id, doc('A', 'B2'), doc('A', 'B'));
    expect(texts(await repos.objectDocs.get(id))).toEqual(['A', 'B2']);
    expect(store.getState().docReplacedVersion).toBe(before);
  });

  it('edits to different paragraphs, one pulled meanwhile and one typed, both survive; that editor reloads', async () => {
    const { repos, store, id } = await note(doc('A', 'B'));
    await repos.objectDocs.save(id, doc('A from phone', 'B')); // a pull landed inside the debounce
    const before = store.getState().docReplacedVersion;

    await store.getState().saveDoc(id, doc('A', 'B typed here'), doc('A', 'B'));

    expect(texts(await repos.objectDocs.get(id))).toEqual(['A from phone', 'B typed here']);
    expect(store.getState().docReplacedVersion).toBe(before + 1);
    expect(store.getState().docReplacedIds).toEqual([id]);
  });

  it('overlapping edits keep the pulled doc and set the typed one aside as a conflict copy', async () => {
    const { db, repos, store, id } = await note(doc('A'));
    await repos.objectDocs.save(id, doc('A from phone'));

    await store.getState().saveDoc(id, doc('A typed here'), doc('A'));

    expect(texts(await repos.objectDocs.get(id))).toEqual(['A from phone']);
    const kept = await db.select<{ tbl: string; pk: string; kind: string; payload: string; device: string }>('SELECT tbl, pk, kind, payload, device FROM sync_conflicts');
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ tbl: 'object_docs', pk: JSON.stringify([id]), kind: 'doc', device: 'mac-1' });
    expect(texts(JSON.parse(kept[0].payload))).toEqual(['A typed here']);
  });

  it('the daily note merges the same way', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId, { deviceId: () => 'mac-1' });
    await store.getState().loadObjectTypes();
    await store.getState().loadObjects();
    await store.getState().saveDaily('2026-11-27', doc('A', 'B'));
    const daily = store.getState().objects.find((o) => o.title === '2026-11-27')!;
    await repos.objectDocs.save(daily.id, doc('A from phone', 'B'));

    await store.getState().saveDaily('2026-11-27', doc('A', 'B typed here'), doc('A', 'B'));

    expect(texts(await repos.objectDocs.get(daily.id))).toEqual(['A from phone', 'B typed here']);
  });
});

describe('ensureDaily', () => {
  it('two calls for the same day at once write one note and report no error', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjectTypes();
    await store.getState().loadObjects();

    const errors: string[] = [];
    store.subscribe((st) => void (st.error && errors.push(st.error)));

    await Promise.all([store.getState().ensureDaily('2026-11-28'), store.getState().ensureDaily('2026-11-28')]);

    expect(errors).toEqual([]);
    expect(await db.select("SELECT id FROM objects WHERE title = '2026-11-28'")).toHaveLength(1);
  });
});
