// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';
import { sweepAttachments } from './attachmentSweep';
import { setMeta, LAST_PULLED_REV, PULLED_ALL_AT } from '../sync/rows';

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date('2026-12-01T09:00:00.000Z');
const at = (days: number) => new Date(T0.getTime() + days * DAY);

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  await db.execute("DELETE FROM sync_meta WHERE key = 'attachment_marks'"); // as before the first sweep
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const note = await repos.objects.create({ typeId: pageTypeId, title: 'Weekly sync' });
  const audio = () => repos.attachments.create({ name: 'Weekly sync.webm', mime: 'audio/webm', size: 3, data: 'AAEC' });
  const show = (...ids: string[]) =>
    repos.objectDocs.save(note.id, { type: 'doc', content: ids.map((id) => ({ type: 'meetingRecording', attrs: { attachmentId: id } })) });
  const ids = async () => (await db.select<{ id: string }>('SELECT id FROM attachments')).map((r) => r.id).sort();
  const syncs = () => setMeta(db, LAST_PULLED_REV, '5');
  const pulledAll = (when: Date) => setMeta(db, PULLED_ALL_AT, when.toISOString());
  return { db, audio, show, ids, syncs, pulledAll };
}

describe('sweepAttachments', () => {
  it('on a computer that does not sync, deletes what no note uses at once', async () => {
    const { db, audio, show, ids } = await setup();
    const [used, orphan] = [await audio(), await audio()];
    await show(used);
    await sweepAttachments(db, T0);
    expect(await ids()).toEqual([used]);
    expect(await ids()).not.toContain(orphan);
  });

  it('sweeps at most once a day', async () => {
    const { db, audio, ids } = await setup();
    await sweepAttachments(db, T0);
    const orphan = await audio();
    await sweepAttachments(db, at(0.5));
    expect(await ids()).toEqual([orphan]);
    await sweepAttachments(db, at(1));
    expect(await ids()).toEqual([]);
  });

  it('on a device that syncs, deletes only what was already unused a sweep ago, after a full pull since', async () => {
    const { db, audio, show, ids, syncs, pulledAll } = await setup();
    await syncs();
    const [orphan, noteComing] = [await audio(), await audio()];
    await sweepAttachments(db, T0);
    expect(await ids()).toEqual([orphan, noteComing].sort()); // marked, not deleted

    await sweepAttachments(db, at(2));
    expect(await ids()).toEqual([orphan, noteComing].sort()); // no full pull since the mark: a cut pull may owe a note

    await show(noteComing); // the pull brings the note that uses it
    await pulledAll(at(1));
    await sweepAttachments(db, at(2));
    expect(await ids()).toEqual([noteComing]);
  });

  it('on a device that syncs, an attachment first unused since the last sweep waits for the next one', async () => {
    const { db, audio, ids, syncs, pulledAll } = await setup();
    await syncs();
    await sweepAttachments(db, T0);
    const later = await audio();
    await pulledAll(at(1));
    await sweepAttachments(db, at(2));
    expect(await ids()).toEqual([later]);
    await pulledAll(at(3));
    await sweepAttachments(db, at(4));
    expect(await ids()).toEqual([]);
  });

  it('starts over from unreadable marks', async () => {
    const { db, audio, ids } = await setup();
    const orphan = await audio();
    await setMeta(db, 'attachment_marks', '{not json');
    await sweepAttachments(db, T0);
    expect(await ids()).not.toContain(orphan);
  });
});
