import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';
import { moveBackTrashedAttachments, purgeExpiredTrash, TRASH_DAYS } from './TrashRepo';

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
    const entry = await repos.trash.moveToTrash(note.id);
    expect(entry).toMatchObject({ id: note.id, title: 'Harbor launch plan', typeId: note.typeId });
    expect(await repos.objects.findById(note.id)).toBeNull();
    expect(await repos.trash.list()).toEqual([entry]);
  });

  it('returns null for an object that is not there', async () => {
    const { repos } = await setup();
    expect(await repos.trash.moveToTrash('nope')).toBeNull();
    expect(await repos.trash.list()).toEqual([]);
  });

  it('keeps its recordings and images in use while it is in the Trash, and restores it with them', async () => {
    const { repos, note, audio, doc, tag } = await setup();
    await repos.trash.moveToTrash(note.id);
    await repos.attachments.deleteUnused([audio]); // what the store does after a delete, and the sweep at start
    expect(await repos.attachments.findUnused()).toEqual([]);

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
    await repos.trash.moveToTrash(note.id);
    await repos.trash.restore(note.id, note.typeId);
    expect((await repos.objects.findById(note.id))?.favoritePosition).toBe(2.5);
  });

  it('restores under the fallback type when its type is gone, and leaves deleted tags off', async () => {
    const { repos, pageType, tag } = await setup();
    const bookType = await repos.objectTypes.create({ name: 'Book' });
    const book = await repos.objects.create({ typeId: bookType.id, title: 'The Quiet Shore' });
    await repos.tags.addTag(book.id, tag.id);
    await repos.trash.moveToTrash(book.id);
    await repos.objectTypes.delete(bookType.id); // no objects left of the type
    await repos.tags.remove(tag.id);

    expect(await repos.trash.restore(book.id, pageType.id)).toBe('restored');
    expect((await repos.objects.findById(book.id))?.typeId).toBe(pageType.id);
    expect(await repos.tags.tagsForObject(book.id)).toEqual([]);
  });

  it('leaves an entry out of the list while an object with the same id is back, and keeps it', async () => {
    const { db, repos, note } = await setup();
    await repos.trash.moveToTrash(note.id);
    await repos.objects.create({ id: note.id, typeId: note.typeId, title: 'Synced back' });
    expect(await repos.trash.restore(note.id, note.typeId)).toBe('exists');
    expect((await repos.objects.findById(note.id))?.title).toBe('Synced back');
    expect(await repos.trash.list()).toEqual([]);
    expect(await db.select('SELECT object_id FROM trash')).toEqual([{ object_id: note.id }]);
  });

  it('reports a missing entry', async () => {
    const { repos, note } = await setup();
    expect(await repos.trash.restore(note.id, note.typeId)).toBe('missing');
  });

  it('purges entries for good, with the recordings only they used', async () => {
    const { db, repos, note, audio, pageType } = await setup();
    const shared = await repos.attachments.create({ name: 'map.png', mime: 'image/png', size: 3, data: 'AQID' });
    const image = (id: string) => ({ type: 'image', attrs: { attachmentId: id } });
    const other = await repos.objects.create({ typeId: pageType.id, title: 'Pier notes' });
    await repos.objectDocs.save(other.id, { type: 'doc', content: [image(shared)] });
    await repos.objectDocs.save(note.id, { type: 'doc', content: [image(audio), image(shared)] });
    await repos.trash.moveToTrash(note.id);

    await repos.trash.purge([note.id]);

    expect(await repos.trash.list()).toEqual([]);
    expect(await db.select('SELECT object_id FROM trash')).toEqual([]);
    expect(await repos.attachments.get(audio)).toBeNull();
    expect(await repos.attachments.get(shared)).not.toBeNull(); // another note still shows it
    expect(await repos.trash.restore(note.id, note.typeId)).toBe('missing');
  });

  it('keeps a recording another object in the Trash still shows', async () => {
    const { repos, note, audio, doc, pageType } = await setup();
    const copy = await repos.objects.create({ typeId: pageType.id, title: 'Harbor launch plan (copy)' });
    await repos.objectDocs.save(copy.id, doc);
    await repos.trash.moveToTrash(note.id);
    await repos.trash.moveToTrash(copy.id);

    await repos.trash.purge([note.id]);

    expect(await repos.attachments.get(audio)).not.toBeNull();
    expect(await repos.trash.restore(copy.id, pageType.id)).toBe('restored');
  });

  it('at start, moves the recordings an earlier build kept apart back, where the entry keeps them in use', async () => {
    const { db, repos, note, audio } = await setup();
    await repos.trash.moveToTrash(note.id);
    // As an earlier build left it: a copy in trash_attachments, gone from the attachments.
    await db.execute(
      `INSERT INTO trash_attachments (object_id, id, name, mime, size, data, created_at)
       SELECT ?, id, name, mime, size, data, created_at FROM attachments WHERE id = ?`,
      [note.id, audio],
    );
    await db.execute('DELETE FROM attachments WHERE id = ?', [audio]);

    await moveBackTrashedAttachments(db);
    await moveBackTrashedAttachments(db); // at every start: a no-op the second time

    expect(await repos.attachments.get(audio)).toMatchObject({ id: audio, data: 'AAEC' });
    expect(await db.select('SELECT * FROM trash_attachments')).toEqual([]);
    expect(await repos.attachments.findUnused()).toEqual([]);
    expect(await repos.trash.restore(note.id, note.typeId)).toBe('restored');
    expect(await repos.attachments.get(audio)).not.toBeNull();
  });

  it(`at start, purges what was deleted more than ${TRASH_DAYS} days ago and keeps the rest`, async () => {
    const { db, repos, note, pageType } = await setup();
    const recent = await repos.objects.create({ typeId: pageType.id, title: 'Recent' });
    await repos.trash.moveToTrash(note.id);
    await repos.trash.moveToTrash(recent.id);
    await db.execute('UPDATE trash SET deleted_at = ? WHERE object_id = ?', ['2026-01-01T09:00:00.000Z', note.id]);
    await db.execute('UPDATE trash SET deleted_at = ? WHERE object_id = ?', ['2026-01-25T09:00:00.000Z', recent.id]);

    await purgeExpiredTrash(db, new Date('2026-02-05T09:00:00.000Z'));

    expect((await repos.trash.list()).map((e) => e.id)).toEqual([recent.id]);
  });
});
