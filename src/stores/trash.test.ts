import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

async function freshStore() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  return { store, repos };
}

const linkTo = (targetId: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId, label: 'Harbor' } }] }],
});

describe('Trash', () => {
  it('a delete moves the object to the Trash and offers Undo', async () => {
    const { store } = await freshStore();
    const id = await store.getState().createObjectTitled('Harbor');
    await store.getState().deleteObject(id);
    const s = store.getState();
    expect(s.objects.some((o) => o.id === id)).toBe(false);
    expect(s.trash.map((e) => e.id)).toEqual([id]);
    expect(s.lastTrashed?.id).toBe(id);
    expect(s.error).toBeNull();
  });

  it('restoring brings the object back with its backlinks, search and to-dos', async () => {
    const { store, repos } = await freshStore();
    const id = await store.getState().createObjectTitled('Harbor');
    const citing = await store.getState().createObjectTitled('Weekly review');
    await store.getState().saveDoc(citing, linkTo(id));
    await store.getState().saveDoc(id, {
      type: 'doc',
      content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 't-harbor', checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Call the marina' }] }] }] }],
    });
    await store.getState().deleteObject(id);
    expect(await store.getState().getBacklinks(id)).toEqual([]);
    expect(store.getState().tasks.some((t) => t.taskId === 't-harbor')).toBe(false);

    expect(await store.getState().restoreObject(id)).toBe('restored');

    const s = store.getState();
    expect(s.objects.find((o) => o.id === id)?.title).toBe('Harbor');
    expect(s.trash).toEqual([]);
    expect(s.lastTrashed).toBeNull();
    expect((await s.getBacklinks(id)).map((b) => b.sourceObjectId)).toEqual([citing]);
    expect((await repos.search.search('marina')).map((h) => h.objectId)).toContain(id);
    expect(s.tasks.some((t) => t.taskId === 't-harbor')).toBe(true);
    expect(s.error).toBeNull();
  });

  it("keeps the recording while the object is in the Trash, and the restore shows it again", async () => {
    const { store, repos } = await freshStore();
    const meeting = await store.getState().createObjectTitled('Kickoff');
    const audio = await repos.attachments.create({ name: 'Kickoff.webm', mime: 'audio/webm', size: 3, data: 'AAEC' });
    await repos.objectDocs.save(meeting, { type: 'doc', content: [{ type: 'meetingRecording', attrs: { recordingId: 'r1', attachmentId: audio } }] });

    await store.getState().deleteObject(meeting);
    expect(await repos.attachments.findUnused()).toEqual([]); // in use by the entry, on every synced device

    await store.getState().restoreObject(meeting);
    expect(await repos.attachments.get(audio)).toMatchObject({ id: audio, data: 'AAEC' });
  });

  it('a relation from another object comes back with the restore', async () => {
    const { store, repos } = await freshStore();
    const projectType = await store.getState().createType({ name: 'Project' });
    await store.getState().updateType(projectType, { properties: [{ id: 'owner', name: 'Owner', kind: 'object' }] });
    const person = await store.getState().createObjectTitled('Ines');
    const project = await store.getState().createObject(projectType);
    await store.getState().setPropertyValue(project, 'owner', [person]);
    expect(await repos.relations.findIncoming(person)).toHaveLength(1);

    await store.getState().deleteObject(person);
    await store.getState().restoreObject(person);

    expect((await repos.relations.findIncoming(person)).map((r) => r.sourceObjectId)).toEqual([project]);
    expect(store.getState().error).toBeNull();
  });

  it('deleting for good and emptying the Trash leave nothing to restore', async () => {
    const { store } = await freshStore();
    const a = await store.getState().createObjectTitled('Harbor');
    const b = await store.getState().createObjectTitled('Orion');
    await store.getState().deleteObject(a);
    await store.getState().deleteObject(b);

    await store.getState().deleteForGood([a]);
    expect(store.getState().trash.map((e) => e.id)).toEqual([b]);
    expect(store.getState().lastTrashed?.id).toBe(b);

    await store.getState().deleteForGood();
    expect(store.getState().trash).toEqual([]);
    expect(store.getState().lastTrashed).toBeNull();
    expect(await store.getState().restoreObject(a)).toBe('missing');
  });

  it("a day's note cleared back to blank goes for good, not to the Trash", async () => {
    const { store } = await freshStore();
    const day = '2026-03-02';
    await store.getState().saveDaily(day, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Draft' }] }] });
    expect(store.getState().objects.some((o) => o.title === day)).toBe(true);
    await store.getState().saveDaily(day, { type: 'doc', content: [{ type: 'paragraph' }] });
    expect(store.getState().objects.some((o) => o.title === day)).toBe(false);
    expect(store.getState().trash).toEqual([]);
  });
});
