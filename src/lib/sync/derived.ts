// Derived data after a pull (spec §11, step 4): search_index, links and relations are not synced, so every
// device rebuilds them for the objects a pull touched, with the same functions the app's own saves use.
import type { Repos } from '../db/index';
import type { SqlClient } from '../db/SqlClient';
import { nowIso } from '../db/ids';
import { markSearchIndexed } from '../db/searchCatchUp';
import type { ObjectType } from '../../types/domain';
import { docPlainText } from '../editor/doc';
import { extractLinkEdges, withLiveLabels } from '../editor/wikilink';
import { extractRelations } from '../types/objectRelations';
import { relinkRestored } from '../db/relinkRestored';
import type { AppliedChange } from './apply';
import { getMeta, getSyncState, setMeta } from './rows';
import { syncedTable } from './tables';

const OBJECT_TABLES = new Set(['objects', 'object_docs']);

/** sync_meta (P2-R10): the objects whose links or relations left out a target that is not here yet, each with
 *  those targets, as a JSON object. A later page or pull may bring a target; the source is rebuilt then. It describes
 *  this database, not a vault, so creating a vault keeps it (vault.ts). */
export const DERIVED_PENDING_KEY = 'derived_pending';

type Pending = ReadonlyMap<string, readonly string[]>;

function parsePending(text: string | null): Pending {
  try {
    const value: unknown = JSON.parse(text ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return new Map();
    return new Map(
      Object.entries(value)
        .map(([id, targets]): [string, string[]] => [id, Array.isArray(targets) ? targets.filter((t) => typeof t === 'string') : []])
        .filter(([, targets]) => targets.length > 0),
    );
  } catch {
    return new Map();
  }
}

/** The ids among `ids` of objects that exist here. */
async function existing(repos: Repos, db: SqlClient | undefined, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  if (!db) {
    const found = new Set<string>();
    for (const id of ids) if (await repos.objects.findById(id)) found.add(id);
    return found;
  }
  const rows = await db.select<{ id: string }>(`SELECT id FROM objects WHERE id IN (${ids.map(() => '?').join(', ')})`, [...ids]);
  return new Set(rows.map((r) => r.id));
}

/** The missing targets that may still come: those this device never had. A target known here (a sync state) and
 *  missing was deleted, here or by a pulled tombstone, so its edge stays out for good. */
async function notHereYet(db: SqlClient, missing: readonly string[]): Promise<string[]> {
  const objects = syncedTable('objects');
  const out: string[] = [];
  for (const id of missing) if (!(await getSyncState(db, objects, [id]))) out.push(id);
  return out;
}

/** Rebuilds the derived rows of every object touched through `objects` or `object_docs`; a gone object leaves the
 *  search index (its links and relations went with it, by cascade). With `db`, an edge left out because its target
 *  is not here yet is remembered (DERIVED_PENDING_KEY): its source is rebuilt by the call whose changes bring that
 *  target, and forgotten once every target it waits for is here or turned out deleted. With `db`, an object back from
 *  the Trash also gets back the links other notes had to it (relinkReturned). */
export async function rebuildDerived(repos: Repos, changes: AppliedChange[], db?: SqlClient): Promise<void> {
  const saved = db ? await getMeta(db, DERIVED_PENDING_KEY) : null;
  const pending = parsePending(saved);
  const arrived = new Set(changes.filter((c) => c.tbl === 'objects').map((c) => String(c.pk[0])));
  const ids = new Set(changes.filter((c) => OBJECT_TABLES.has(c.tbl)).map((c) => String(c.pk[0])));
  for (const [source, targets] of pending) if (targets.some((t) => arrived.has(t))) ids.add(source);
  // An object's row may bring a new title: the objects linking to it show it in their search text.
  for (const source of await repos.links.sourcesOf([...arrived])) ids.add(source);
  const types = new Map<string, ObjectType | null>();
  const next = new Map(pending);
  for (const id of ids) {
    let left: string[];
    try {
      left = await rebuildObject(repos, db, id, types);
    } catch (e) {
      // Derived data can be rebuilt: one object that cannot be must never stop a pull or a join. It is rebuilt the
      // next time it changes, and is not kept pending, so no later pull retries it.
      console.warn(`[annoto] rebuilding the derived data of object ${id} failed; skipped:`, e);
      next.delete(id);
      continue;
    }
    const waiting = db ? await notHereYet(db, left) : [];
    if (waiting.length) next.set(id, waiting);
    else next.delete(id);
  }
  const text = JSON.stringify(Object.fromEntries(next));
  if (db && text !== (saved ?? '{}')) await setMeta(db, DERIVED_PENDING_KEY, text);
  if (!db) return;
  try {
    await relinkReturned(repos, db, changes);
  } catch (e) {
    // As above: never stops a pull. The links come back when the notes that hold them change.
    console.warn('[annoto] rebuilding the links to objects back from the Trash failed; skipped:', e);
  }
}

/** Objects a sync brought back from the Trash: restored on another device, or kept by an edit made there after the
 *  delete (sync's update wins). The links and relations other notes had to one went with its delete here, so they are
 *  rebuilt as a restore here rebuilds them. Such an object is here, and the pull brought a change to its entry, or
 *  brought the object while its entry is still here. */
async function relinkReturned(repos: Repos, db: SqlClient, changes: AppliedChange[]): Promise<void> {
  const ids = (tbl: string) => changes.filter((c) => c.tbl === tbl).map((c) => String(c.pk[0]));
  const trashed = ids('trash'); // a page's worth at most
  const arrived = new Set(ids('objects')); // every object at the end of a join: never bound one by one
  if (!trashed.length && !arrived.size) return;
  const live = await db.select<{ id: string }>(
    `SELECT id FROM objects WHERE id IN (${trashed.map(() => '?').join(', ')})`,
    trashed,
  );
  const withEntry = await db.select<{ id: string }>('SELECT object_id AS id FROM trash WHERE object_id IN (SELECT id FROM objects)');
  const back = new Set([...live.map((r) => r.id), ...withEntry.map((r) => r.id).filter((id) => arrived.has(id))]);
  if (!back.size) return;
  const objects = await repos.objects.findAll();
  const types = await repos.objectTypes.findAll();
  for (const id of back) await relinkRestored(repos, id, objects, types);
}

/** Rebuilds the derived rows of every object here, and drops the search entries of objects gone: once, at the end
 *  of a join (I2), so a first pull cut between a page's rows and their rebuild, by this build or an earlier one,
 *  leaves nothing out. */
export async function rebuildAllDerived(repos: Repos, db: SqlClient): Promise<void> {
  const startedAt = nowIso();
  const ids = await db.select<{ id: string }>('SELECT id FROM objects UNION SELECT object_id FROM search_index');
  await rebuildDerived(repos, ids.map((r) => ({ tbl: 'objects', pk: [r.id] })), db);
  await markSearchIndexed(db, startedAt); // the start that follows has nothing to index again
}

/** Rebuilds one object's search entry, links and relations; returns the targets left out for not being here. */
async function rebuildObject(
  repos: Repos,
  db: SqlClient | undefined,
  id: string,
  types: Map<string, ObjectType | null>,
): Promise<string[]> {
  const obj = await repos.objects.findById(id);
  if (!obj) {
    await repos.search.removeObject(id);
    return [];
  }
  const doc = await repos.objectDocs.get(id);
  const linkTargets = extractLinkEdges(doc);
  const titles = await repos.objects.titles(linkTargets);
  await repos.search.indexObject({ objectId: id, title: obj.title, body: doc ? docPlainText(withLiveLabels(doc, (t) => titles.get(t))) : '' });
  if (!types.has(obj.typeId)) types.set(obj.typeId, await repos.objectTypes.findById(obj.typeId));
  const edges = extractRelations(types.get(obj.typeId)?.properties ?? [], obj.properties);
  const targets = [...new Set([...linkTargets, ...edges.map((e) => e.targetId)])];
  const here = await existing(repos, db, targets);
  await repos.links.syncForObject(id, linkTargets);
  // A relation row needs its target here (foreign key); a target missing here is skipped, as links are.
  await repos.relations.syncForObject({ sourceObjectId: id, edges: edges.filter((e) => here.has(e.targetId)) });
  return targets.filter((t) => !here.has(t));
}
