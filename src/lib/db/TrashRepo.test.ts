import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';
import { purgeExpiredTrash, TRASH_DAYS } from './TrashRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageType = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!;
  const note = await repos.objects.create({ typeId: pageType.id, title: 'Harbor launch plan' });
  const audio = await repos.attachments.create({ name: 'kickoff.webm', mime: 'audio/webm', size: 3, data: 'AAEC' });
  const doc = { type: 'doc', content: [{ type: 'meetingRecording', attrs: { recordingId: 'r1', attachmentId: audio } }] };
  await repos.objectDocs.save(note.id, doc);
  const tag = await repos.tags.findOrCreate('launch');
  await repos.tags.addTag(note.id, tag.id);
  return { db, repos, pageType, note, audio, doc, tag };
}

describe('TrashRepo', () => {
  it('moves an object to the Trash: it leaves the objects and shows in the list', async () => {
    const { repos, note } = await setup();
    const entry = await repos.trash.moveToTrash(note.id, []);
    expect(entry).toMatchObject({ id: note.id, title: 'Harbor launch plan', typeId: note.typeId });
    expect(await repos.objects.findById(note.id)).toBeNull();
    expect(await repos.trash.list()).toEqual([entry]);
  });

  it('returns null for an object that is not there', async () => {
    const { repos } = await setup();
    expect(await repos.trash.moveToTrash('nope', [])).toBeNull();
    expect(await repos.trash.list()).toEqual([]);
  });

  it('restores the object with its id, doc, tags and attachments', async () => {
    const { repos, note, audio, doc, tag } = await setup();
    await repos.trash.moveToTrash(note.id, [audio]);
    await repos.attachments.remove([audio]); // the store deletes what no note uses
    expect(await repos.attachments.get(audio)).toBeNull();

    expect(await repos.trash.restore(note.id, note.typeId)).toBe('restored');

    const back = await repos.objects.findById(note.id);
    expect(back).toMatchObject({ id: note.id, title: 'Harbor launch plan', typeId: note.typeId, createdAt: note.createdAt });
    expect(await repos.objectDocs.get(note.id)).toEqual(doc);
    expect((await repos.tags.tagsForObject(note.id)).map((t) => t.id)).toEqual([tag.id]);
    expect(await repos.attachments.get(audio)).toMatchObject({ id: audio, name: 'kickoff.webm', data: 'AAEC' });
    expect(await repos.trash.list()).toEqual([]);
  });

  it('restores a favorite in its place', async () => {
    const { repos, note } = await setup();
    await repos.objects.setFavoritePosition(note.id, 2.5);
    await repos.trash.moveToTrash(note.id, []);
    await repos.trash.restore(note.id, note.typeId);
    expect((await repos.objects.findById(note.id))?.favoritePosition).toBe(2.5);
  });

  it('restores under the fallback type when its type is gone, and leaves deleted tags off', async () => {
    const { repos, pageType, tag } = await setup();
    const bookType = await repos.objectTypes.create({ name: 'Book' });
    const book = await repos.objects.create({ typeId: bookType.id, title: 'The Quiet Shore' });
    await repos.tags.addTag(book.id, tag.id);
    await repos.trash.moveToTrash(book.id, []);
    await repos.objectTypes.delete(bookType.id); // no objects left of the type
    await repos.tags.remove(tag.id);

    expect(await repos.trash.restore(book.id, pageType.id)).toBe('restored');
    expect((await repos.objects.findById(book.id))?.typeId).toBe(pageType.id);
    expect(await repos.tags.tagsForObject(book.id)).toEqual([]);
  });

  it('keeps the entry when an object with the same id is back already', async () => {
    const { repos, note } = await setup();
    await repos.trash.moveToTrash(note.id, []);
    await repos.objects.create({ id: note.id, typeId: note.typeId, title: 'Synced back' });
    expect(await repos.trash.restore(note.id, note.typeId)).toBe('exists');
    expect((await repos.objects.findById(note.id))?.title).toBe('Synced back');
    expect(await repos.trash.list()).toHaveLength(1);
  });

  it('reports a missing entry', async () => {
    const { repos, note } = await setup();
    expect(await repos.trash.restore(note.id, note.typeId)).toBe('missing');
  });

  it('purges entries for good, attachments included', async () => {
    const { db, repos, note, audio } = await setup();
    await repos.trash.moveToTrash(note.id, [audio]);
    await repos.trash.purge([note.id]);
    expect(await repos.trash.list()).toEqual([]);
    expect(await db.select('SELECT * FROM trash_attachments')).toEqual([]);
    expect(await repos.trash.restore(note.id, note.typeId)).toBe('missing');
  });

  it(`at start, purges what was deleted more than ${TRASH_DAYS} days ago and keeps the rest`, async () => {
    const { db, repos, note, pageType } = await setup();
    const recent = await repos.objects.create({ typeId: pageType.id, title: 'Recent' });
    await repos.trash.moveToTrash(note.id, []);
    await repos.trash.moveToTrash(recent.id, []);
    await db.execute('UPDATE trash SET deleted_at = ? WHERE object_id = ?', ['2026-01-01T09:00:00.000Z', note.id]);
    await db.execute('UPDATE trash SET deleted_at = ? WHERE object_id = ?', ['2026-01-25T09:00:00.000Z', recent.id]);

    await purgeExpiredTrash(db, new Date('2026-02-05T09:00:00.000Z'));

    expect((await repos.trash.list()).map((e) => e.id)).toEqual([recent.id]);
  });
});
