// @vitest-environment node
// Version history in the workspace: the merge in an editor's save keeps the pulled doc first, and Restore puts a version
// back as the note, keeping the one it replaces.
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import type { ProseMirrorJSON } from '../types/domain';
import { createWorkspaceStore } from './useWorkspaceStore';

const para = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...texts: string[]): ProseMirrorJSON => ({ type: 'doc', content: texts.map(para) });

async function note(start: ProseMirrorJSON) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId, { deviceId: () => 'mac-1' });
  await store.getState().loadObjects();
  const obj = await repos.objects.create({ typeId: pageTypeId, title: 'Harbor launch plan' });
  await repos.objectDocs.save(obj.id, start);
  return { db, repos, store, id: obj.id };
}

describe('version history in the workspace', () => {
  it('an editor save merging a doc pulled meanwhile keeps the pulled doc as a version first', async () => {
    const { repos, store, id } = await note(doc('A', 'B'));
    await repos.objectDocs.save(id, doc('A from phone', 'B')); // a pull landed inside the debounce

    await store.getState().saveDoc(id, doc('A', 'B typed here'), doc('A', 'B'));

    const versions = await store.getState().listVersions(id);
    expect(versions.map((v) => v.reason)).toEqual(['merge']);
    expect(JSON.parse((await store.getState().versionText(versions[0].id))!)).toEqual(doc('A from phone', 'B'));
  });

  it('Restore makes the version the note, keeps the doc it replaced, reloads the open editor, and finds its words', async () => {
    const { db, repos, store, id } = await note(doc('Quarterly goals'));
    const original = (await db.select<{ doc: string }>('SELECT doc FROM object_docs'))[0].doc;
    await store.getState().saveDoc(id, doc('Everything deleted by mistake'), undefined, 'merge');
    const [kept] = await store.getState().listVersions(id);
    const before = store.getState().docReplacedVersion;

    const replaced = await store.getState().restoreVersion(id, (await store.getState().versionText(kept.id))!);

    expect((await db.select<{ doc: string }>('SELECT doc FROM object_docs'))[0].doc).toBe(original);
    const after = await store.getState().listVersions(id);
    expect(after[0].reason).toBe('restore');
    expect(JSON.parse((await store.getState().versionText(after[0].id))!)).toEqual(doc('Everything deleted by mistake'));
    expect(store.getState().docReplacedVersion).toBe(before + 1);
    expect(store.getState().docReplacedIds).toEqual([id]);
    expect(JSON.parse(replaced!)).toEqual(doc('Everything deleted by mistake')); // what Undo puts back
    expect((await repos.search.search('quarterly')).map((h) => h.objectId)).toEqual([id]);
  });

  it('a version that cannot be read is not restored, and says so', async () => {
    const { repos, store, id } = await note(doc('Kept as it is'));
    await expect(store.getState().restoreVersion(id, '{"not":"a doc"}')).rejects.toThrow(/can't be read/);
    expect(await repos.objectDocs.get(id)).toEqual(doc('Kept as it is'));
  });

  it('says so when the version could not be written (the note is gone)', async () => {
    const { repos, store, id } = await note(doc('Gone soon'));
    await repos.objects.delete(id);
    await expect(store.getState().restoreVersion(id, JSON.stringify(doc('Back')))).rejects.toThrow(/couldn't be restored/);
  });
});
