// The word index (search_index) at start. Every save, import and pull keeps it, so a start only finishes what one of
// them left undone: notes with no entry, notes written since the last check whose entry may not have been, and entries
// of notes gone. It runs behind the open window, a batch at a time, and a start cut short goes on at the next one.
// Rebuilding it all before the window, as every desktop start did, took 5 s on 5,000 notes; behind a locked screen
// it never ended on a large workspace, because the system suspends a page nobody sees a few seconds after it loads.
import type { SqlClient } from './SqlClient';
import { createRepos, type Repos } from './index';
import { nowIso } from './ids';
import { ensureSearchIndex } from './migrations';
import { SEARCH_INDEX_DAMAGED, SEARCH_INDEX_KEY, isDamage } from './SearchRepo';
import { withWriteQueue } from './writeQueue';
import { docPlainText } from '../editor/doc';
import { extractLinkEdges, withLiveLabels } from '../editor/wikilink';
import { getMeta, setMeta } from '../sync/rows';

/** What the index holds of a note. Bump it when docPlainText or withLiveLabels reads a note differently: each
 *  database then indexes its notes once more, and search answers from the old entries until they are replaced. */
const SEARCH_TEXT_VERSION = 1;

/** Notes read and written at a time: a save waits for one batch at most, and typing never does. */
const BATCH = 100;

/** Half of an emoji cut in two: SQLite's JSON would store bytes that are no text, and no search could read them back. */
const wellFormed = (text: string): string => text.replace(/\p{Cs}/gu, '\uFFFD');

/** What sync_meta holds under SEARCH_INDEX_KEY, as JSON. */
interface IndexState {
  version: number;
  /** Notes changed from this time on are indexed again: the save may have ended before its entry was written. */
  since: string;
  /** While a new version's entries replace the old: the last old rowid. Entries up to it are still to do. */
  oldUpTo: number;
}

/** Null when the index was never checked. */
function parseState(text: string | null): IndexState | null {
  try {
    const s = JSON.parse(text ?? 'null') as Partial<IndexState> | null;
    return s && typeof s.version === 'number' && typeof s.since === 'string' ? { version: s.version, since: s.since, oldUpTo: Number(s.oldUpTo) || 0 } : null;
  } catch {
    return null;
  }
}

const save = (db: SqlClient, state: IndexState): Promise<void> => setMeta(db, SEARCH_INDEX_KEY, JSON.stringify(state));

/** The index holds every note as it was at `since` (the end of a join wrote them all: derived.ts). */
export const markSearchIndexed = (db: SqlClient, since: string): Promise<void> => save(db, { version: SEARCH_TEXT_VERSION, since, oldUpTo: 0 });

/** Writes the entries of `ids` again, from the notes as they are. In the write queue, reads included: a save meanwhile
 *  writes its entry after this one, never under it. A note gone meanwhile stays out. */
function indexBatch(db: SqlClient, repos: Repos, ids: string[]): Promise<void> {
  return withWriteQueue(db, async () => {
    const docs = new Map((await repos.objectDocs.getMany(ids)).map((d) => [d.objectId, d.doc]));
    const titles = await repos.objects.titles([...ids, ...[...docs.values()].flatMap((doc) => extractLinkEdges(doc))]);
    const rows = ids.map((id) => {
      const doc = docs.get(id);
      return [id, wellFormed(titles.get(id) ?? ''), doc ? wellFormed(docPlainText(withLiveLabels(doc, (t) => titles.get(t)))) : ''];
    });
    await db.execute('DELETE FROM search_index WHERE object_id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)]);
    await db.execute(
      `INSERT INTO search_index (object_id, title, body)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?)
       WHERE json_extract(value, '$[0]') IN (SELECT id FROM objects)`,
      [JSON.stringify(rows)],
    );
  });
}

async function catchUp(db: SqlClient, repos: Repos): Promise<void> {
  const startedAt = nowIso();
  let state = parseState(await getMeta(db, SEARCH_INDEX_KEY));
  if (state?.version !== SEARCH_TEXT_VERSION) {
    const [last] = await db.select<{ id: number | null }>('SELECT MAX(rowid) AS id FROM search_index');
    state = { version: SEARCH_TEXT_VERSION, since: startedAt, oldUpTo: last?.id ?? 0 };
    await save(db, state);
  }
  await db.execute('DELETE FROM search_index WHERE object_id NOT IN (SELECT id FROM objects)');
  // A note linking to one that changed shows its title: a rename cut short left some behind.
  const behind = await db.select<{ id: string }>(
    `WITH changed AS (
       SELECT id FROM objects WHERE updated_at >= ?
       UNION SELECT object_id FROM object_docs WHERE updated_at >= ?
     )
     SELECT id FROM objects
     WHERE id NOT IN (SELECT object_id FROM search_index WHERE rowid > ?)
       OR id IN (SELECT id FROM changed)
       OR id IN (SELECT source_object_id FROM links WHERE target_object_id IN (SELECT id FROM changed))`,
    [state.since, state.since, state.oldUpTo],
  );
  for (let i = 0; i < behind.length; i += BATCH) await indexBatch(db, repos, behind.slice(i, i + BATCH).map((r) => r.id));
  await markSearchIndexed(db, startedAt);
}

/** Brings the word index up to date with the notes. A damaged one is made anew, once. */
export async function catchUpSearch(db: SqlClient): Promise<void> {
  const repos = createRepos(db);
  try {
    if ((await getMeta(db, SEARCH_INDEX_KEY)) !== SEARCH_INDEX_DAMAGED) return await catchUp(db, repos);
  } catch (e) {
    if (!isDamage(e)) throw e;
    console.warn('[annoto] the search index is damaged and is made anew:', e);
  }
  await withWriteQueue(db, async () => {
    await db.execute('DROP TABLE IF EXISTS search_index');
    await ensureSearchIndex(db);
    await markSearchIndexed(db, nowIso()); // empty, so every note counts as missing, now or at the next start
  });
  await catchUp(db, repos);
}
