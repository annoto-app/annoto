import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createAttachmentRepo } from './AttachmentRepo';
import { createRepos } from './index';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  return createAttachmentRepo(db);
}

/** A database with one note, plus helpers to put attachments in notes, templates and set-aside conflicts. */
async function withNote() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageType = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!;
  const note = await repos.objects.create({ typeId: pageType.id, title: 'Weekly sync' });
  const audio = () => repos.attachments.create({ name: 'Weekly sync.webm', mime: 'audio/webm', size: 3, data: 'AAEC' });
  const docUsing = (...ids: string[]) => ({
    type: 'doc',
    content: ids.map((id) => ({ type: 'meetingRecording', attrs: { recordingId: `r-${id}`, attachmentId: id } })),
  });
  const ids = async () => (await db.select<{ id: string }>('SELECT id FROM attachments ORDER BY id')).map((r) => r.id).sort();
  return { db, repos, pageType, note, audio, docUsing, ids };
}

describe('AttachmentRepo', () => {
  it('stores a file as base64 and reads it back by id', async () => {
    const repo = await setup();
    const id = await repo.create({ name: 'memo.m4a', mime: 'audio/mp4', size: 3, data: 'AAEC' });
    expect(await repo.get(id)).toEqual({ id, name: 'memo.m4a', mime: 'audio/mp4', size: 3, data: 'AAEC' });
  });

  it('returns null for an unknown id', async () => {
    const repo = await setup();
    expect(await repo.get('nope')).toBeNull();
  });

  it('lists the attachments a note uses', async () => {
    const { repos, note, audio, docUsing } = await withNote();
    const used = await audio();
    await audio(); // in no note
    await repos.objectDocs.save(note.id, docUsing(used));
    expect(await repos.attachments.usedBy(note.id)).toEqual([used]);
  });

  it('deletes the listed attachments no note uses, and keeps the rest', async () => {
    const { repos, note, audio, docUsing, ids } = await withNote();
    const [inNote, unused, unlisted] = [await audio(), await audio(), await audio()];
    await repos.objectDocs.save(note.id, docUsing(inNote));
    await repos.attachments.deleteUnused([inNote, unused]);
    expect(await ids()).toEqual([inNote, unlisted].sort());
  });

  it('with no list, deletes every attachment that no note, template or set-aside version uses', async () => {
    const { db, repos, pageType, note, audio, docUsing, ids } = await withNote();
    const [inNote, inTemplate, inConflict, orphan] = [await audio(), await audio(), await audio(), await audio()];
    await repos.objectDocs.save(note.id, docUsing(inNote));
    await db.execute('UPDATE object_types SET template = ? WHERE id = ?', [JSON.stringify(docUsing(inTemplate)), pageType.id]);
    await repos.conflicts.keepDoc(note.id, JSON.stringify(docUsing(inConflict)), 'phone');
    await repos.attachments.deleteUnused();
    expect(await ids()).toEqual([inNote, inTemplate, inConflict].sort());
    expect(await ids()).not.toContain(orphan);
  });

  it('a deleted attachment is queued for sync, so the server drops its copy too', async () => {
    const { db, repos, audio } = await withNote();
    const orphan = await audio();
    await db.execute('DELETE FROM sync_dirty');
    await repos.attachments.deleteUnused([orphan]);
    expect(await db.select('SELECT tbl, pk FROM sync_dirty')).toEqual([{ tbl: 'attachments', pk: JSON.stringify([orphan]) }]);
  });
});
