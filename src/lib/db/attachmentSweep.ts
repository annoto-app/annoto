// Deletes the attachments no note uses any more: the audio of a recording block someone removed, an image cut from a
// note. Deleting a note deletes its own at once (useWorkspaceStore.deleteObject); this catches the rest at start-up,
// where no editor holds an undo history that could bring a block back.
import type { SqlClient } from './SqlClient';
import { createAttachmentRepo } from './AttachmentRepo';
import { getMeta, setMeta, LAST_PULLED_REV, PULLED_ALL_AT } from '../sync/rows';

/** sync_meta: the attachments nothing used at the last sweep, and when, as { at, ids }. Each device keeps its own. */
const MARKS_KEY = 'attachment_marks';
/** At most one sweep a day: it reads every doc that holds media (about 150 ms on a 30 MB vault). */
const SWEEP_EVERY_MS = 24 * 60 * 60 * 1000;

interface Marks {
  at: string;
  ids: string[];
}

function parseMarks(raw: string | null): Marks | null {
  try {
    const m = raw ? (JSON.parse(raw) as Partial<Marks>) : null;
    return m && typeof m.at === 'string' && Array.isArray(m.ids) ? { at: m.at, ids: m.ids.filter((id) => typeof id === 'string') } : null;
  } catch {
    return null; // unreadable: start over, deleting nothing on a device that syncs
  }
}

/** A device that syncs may hold an attachment whose note a cut pull has not brought yet (the server keeps rows in the
 *  order of their last edit, so a note edited after its audio comes later). It deletes only what was unused at the
 *  last sweep too, once a pull that applied everything has ended since. A device that does not sync deletes at once. */
export async function sweepAttachments(db: SqlClient, now = new Date()): Promise<void> {
  const marks = parseMarks(await getMeta(db, MARKS_KEY));
  if (marks && now.getTime() - Date.parse(marks.at) < SWEEP_EVERY_MS) return;
  const syncs = (await getMeta(db, LAST_PULLED_REV)) !== null;
  if (syncs && marks && ((await getMeta(db, PULLED_ALL_AT)) ?? '') <= marks.at) return;

  const repo = createAttachmentRepo(db);
  const unused = await repo.findUnused();
  const marked = new Set(marks?.ids ?? []);
  const doomed = new Set(syncs ? unused.filter((id) => marked.has(id)) : unused);
  await repo.remove([...doomed]);
  await setMeta(db, MARKS_KEY, JSON.stringify({ at: now.toISOString(), ids: unused.filter((id) => !doomed.has(id)) }));
}
