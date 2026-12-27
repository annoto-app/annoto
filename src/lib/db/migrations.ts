import type { SqlClient } from './SqlClient';
import { nowIso } from './ids';
import { stampDataFormat } from './dataFormat';
import { installSyncTriggers } from '../sync/triggers';
import { absorbCarriedColumns, SYNCED_COLUMNS_KEY } from '../sync/absorb';
import { getMeta, setMeta } from '../sync/rows';
import { createBlockRepo } from './BlockRepo';
import { createObjectDocRepo } from './ObjectDocRepo';
import { createLinkRepo } from './LinkRepo';
import { sweepAttachments } from './attachmentSweep';
import { moveBackTrashedAttachments, purgeExpiredTrash } from './TrashRepo';
import { pruneClosedFeedItems } from './FeedRepo';
import { VERSION_TABLES, pruneVersions } from './VersionRepo';
import { AI_CHANGE_TABLES, pruneAiChanges } from './AiChangeRepo';
import { MEANING_TABLES } from './MeaningRepo';
import { blocksToDoc, dedupeTodoIds } from '../editor/doc';
import { extractLinkEdges } from '../editor/wikilink';
import { queryToFilterTree } from '../collections/migrateFilter';
import { BUILTIN_COLLECTIONS } from '../collections/collectionSeeds';
import type { Surface } from '../collections/types';
import type { ProseMirrorJSON } from '../../types/domain';
import { DAILY_TEMPLATES, SECTION_CAPTIONS, SECTION_ICONS, isBlankDoc, parseTemplateSet } from '../editor/template';

async function ensureColumn(db: SqlClient, table: string, column: string, decl: string): Promise<void> {
  const cols = await db.select<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
  }
}

/** The word index, empty when it was not there: searchCatchUp.ts fills it behind the open window. */
export async function ensureSearchIndex(db: SqlClient): Promise<void> {
  try {
    await db.execute(
      `CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(object_id UNINDEXED, title, body, tokenize='unicode61')`,
    );
  } catch (e) {
    console.warn('[annoto] FTS5 unavailable, falling back to plain search_index table:', e);
    await db.execute(
      `CREATE TABLE IF NOT EXISTS search_index (object_id TEXT PRIMARY KEY, title TEXT, body TEXT)`,
    );
  }
}

const MIGRATION_001 = [
  `CREATE TABLE IF NOT EXISTS object_types (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT,
    color TEXT,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    properties TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS objects (
    id TEXT PRIMARY KEY,
    type_id TEXT NOT NULL REFERENCES object_types(id),
    title TEXT NOT NULL DEFAULT '',
    properties TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_objects_type ON objects(type_id)`,
  `CREATE TABLE IF NOT EXISTS blocks (
    id TEXT PRIMARY KEY,
    object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    parent_block_id TEXT REFERENCES blocks(id) ON DELETE CASCADE,
    position REAL NOT NULL,
    type TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_blocks_object ON blocks(object_id)`,
  `CREATE INDEX IF NOT EXISTS idx_blocks_parent ON blocks(parent_block_id)`,
];

const MIGRATION_002 = [
  `CREATE TABLE IF NOT EXISTS links (
    id TEXT PRIMARY KEY,
    source_block_id TEXT NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
    source_object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    target_object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_links_target ON links(target_object_id)`,
  // NOTE: the historical idx_links_source_block index is intentionally omitted —
  // migration 009 drops & recreates `links` object-anchored (no source_block_id),
  // so creating an index on that column would fail on a re-run.
];

const MIGRATION_003 = [
  `CREATE TABLE IF NOT EXISTS relations (
    id TEXT PRIMARY KEY,
    source_object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    source_property_id TEXT NOT NULL,
    target_object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_relations_target ON relations(target_object_id)`,
  `CREATE INDEX IF NOT EXISTS idx_relations_source ON relations(source_object_id)`,
];

const MIGRATION_004 = [
  `CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS object_tags (
    object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (object_id, tag_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_object_tags_tag ON object_tags(tag_id)`,
];

const MIGRATION_005 = [
  `CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type_id TEXT NOT NULL REFERENCES object_types(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_type_name ON collections(type_id, name COLLATE NOCASE)`,
  `CREATE TABLE IF NOT EXISTS collection_objects (
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    position REAL NOT NULL,
    PRIMARY KEY (collection_id, object_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_collection_objects_collection ON collection_objects(collection_id)`,
];

const MIGRATION_006 = [
  `CREATE TABLE IF NOT EXISTS queries (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type_id TEXT NOT NULL REFERENCES object_types(id) ON DELETE CASCADE,
    filters TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

const MIGRATION_008 = [
  `CREATE TABLE IF NOT EXISTS object_docs (
    object_id TEXT PRIMARY KEY REFERENCES objects(id) ON DELETE CASCADE,
    doc TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  // The Home's activity reads edit times without touching the doc bodies (LinkRepo.activityStamp, updatedAtAll).
  `CREATE INDEX IF NOT EXISTS idx_object_docs_updated ON object_docs(updated_at, object_id)`,
];

// `links` is a fully-derived index — drop & recreate it object-anchored (no
// source_block_id). Rebuilt from object_docs after the blocks→doc fold.
const MIGRATION_009 = [
  `DROP TABLE IF EXISTS links`,
  `CREATE TABLE links (
    id TEXT PRIMARY KEY,
    source_object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    target_object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_links_target ON links(target_object_id)`,
  `CREATE INDEX IF NOT EXISTS idx_links_source_object ON links(source_object_id)`,
  // One row per (source, target). Paired with INSERT OR IGNORE in LinkRepo so
  // overlapping DELETE+INSERT passes (StrictMode double-invoke) can't duplicate.
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_links_source_target ON links(source_object_id, target_object_id)`,
];

const MIGRATION_010 = [
  `CREATE TABLE IF NOT EXISTS collection_defs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT,
    color TEXT,
    source TEXT NOT NULL,
    filter TEXT NOT NULL,
    views TEXT NOT NULL,
    owner_type_id TEXT,
    created_at TEXT NOT NULL
  )`,
];

// Daily habit check-ins (habits themselves live on the Daily Note template set).
const MIGRATION_011 = [
  `CREATE TABLE IF NOT EXISTS habit_checkins (
    day TEXT NOT NULL,
    habit_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (day, habit_id)
  )`,
];

// Media in notes (images, audio memos). Deleting a note deletes the ones only it used; the start-up sweep deletes
// the rest nothing uses (attachmentSweep.ts).
const MIGRATION_012 = [
  `CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

// Home feed written by an external AI through Annoto's MCP (spec 2026-10-18 §6.2).
// Closed rows go after 30 days: planSnapshot and pruneClosedFeedItems (FeedRepo).
const MIGRATION_013 = [
  `CREATE TABLE IF NOT EXISTS feed_items (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    title TEXT NOT NULL,
    who TEXT,
    where_label TEXT,
    url TEXT,
    urgency TEXT NOT NULL,
    rank INTEGER NOT NULL,
    occurred_at TEXT NOT NULL,
    last_activity_at TEXT NOT NULL,
    due TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    converted_ref TEXT,
    closed_at TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE (source, external_id)
  )`,
  `CREATE TABLE IF NOT EXISTS feed_sync (
    source TEXT PRIMARY KEY,
    last_synced_at TEXT NOT NULL,
    client_name TEXT
  )`,
];

/**
 * Feed item kinds (LifeOS Home §5): add `kind` and the JSON `data` column once. Rows
 * written before kinds existed are asks, except ClickUp's, which were tasks.
 */
export async function migrateFeedKinds(db: SqlClient): Promise<void> {
  // Each column on its own, so a crash between the steps is finished on the next start.
  const hadKind = (await db.select<{ name: string }>('PRAGMA table_info(feed_items)')).some((c) => c.name === 'kind');
  if (!hadKind) {
    await db.execute("ALTER TABLE feed_items ADD COLUMN kind TEXT NOT NULL DEFAULT 'ask'");
    await db.execute("UPDATE feed_items SET kind = 'task' WHERE source = 'clickup'");
  }
  await ensureColumn(db, 'feed_items', 'data', 'TEXT');
}

// Calendars (spec 2026-10-19 LifeOS piece 2 §5): expanded occurrences, replaced per calendar on
// every good fetch, and one status row per calendar. The links themselves live in Rust, never here.
const MIGRATION_014 = [
  `CREATE TABLE IF NOT EXISTS calendar_events (
    calendar_id TEXT NOT NULL,
    key TEXT NOT NULL,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    all_day INTEGER NOT NULL,
    title TEXT NOT NULL,
    location TEXT,
    description TEXT,
    attendees TEXT NOT NULL,
    video_url TEXT,
    first_day TEXT NOT NULL,
    last_day TEXT NOT NULL,
    PRIMARY KEY (calendar_id, key)
  )`,
  'CREATE INDEX IF NOT EXISTS calendar_events_days ON calendar_events (first_day, last_day)',
  `CREATE TABLE IF NOT EXISTS calendar_status (
    calendar_id TEXT PRIMARY KEY,
    last_attempt_at TEXT NOT NULL,
    last_success_at TEXT,
    error TEXT,
    event_count INTEGER NOT NULL DEFAULT 0
  )`,
  // Which Meeting note belongs to which occurrence: kept out of the note, where it would show.
  `CREATE TABLE IF NOT EXISTS calendar_notes (
    event_key TEXT PRIMARY KEY,
    object_id TEXT NOT NULL
  )`,
];

// Who a meeting's attendees are (spec 2026-10-19 meeting people §4.4, §5): the person's answers,
// kept out of every note. key = attendee email (or `name:` + name for events cached without one).
const MIGRATION_015 = [
  `CREATE TABLE IF NOT EXISTS attendee_memory (
    key TEXT NOT NULL,
    person_id TEXT NOT NULL,
    is_person INTEGER NOT NULL,
    PRIMARY KEY (key, person_id)
  )`,
  `CREATE TABLE IF NOT EXISTS meeting_left_out (
    note_id TEXT NOT NULL,
    key TEXT NOT NULL,
    PRIMARY KEY (note_id, key)
  )`,
];

// End-to-end encrypted sync (spec 2026-11-07): bookkeeping tables. sync_dirty is filled by triggers.
const MIGRATION_016 = [
  `CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sync_dirty (
    tbl TEXT NOT NULL,
    pk TEXT NOT NULL,
    PRIMARY KEY (tbl, pk)
  )`,
  `CREATE TABLE IF NOT EXISTS sync_rows (
    tbl TEXT NOT NULL,
    pk TEXT NOT NULL,
    rev INTEGER NOT NULL,
    hash TEXT NOT NULL,
    base TEXT,
    ahead INTEGER, -- a newer server rev seen but not applied (a local edit kept); cleared when rev advances
    PRIMARY KEY (tbl, pk)
  )`,
  `CREATE TABLE IF NOT EXISTS sync_conflicts (
    id TEXT PRIMARY KEY,
    tbl TEXT NOT NULL,
    pk TEXT NOT NULL,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    device TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

// The Trash (TrashRepo.ts): deleted objects, kept for 30 days. `trash` syncs (lib/sync/tables.ts). trash_attachments
// held the recordings and images only they used, on one device: no longer written (moveBackTrashedAttachments).
const MIGRATION_017 = [
  `CREATE TABLE IF NOT EXISTS trash (
    object_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    type_id TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    snapshot TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS trash_attachments (
    object_id TEXT NOT NULL REFERENCES trash(object_id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (object_id, id)
  )`,
];

// Unlinked mentions set aside with Ignore (MentionIgnoreRepo.ts): this device only, not synced. snippet '' = the whole
// source note. A new table: older versions leave it alone, so the data format stays.
const MIGRATION_018 = [
  `CREATE TABLE IF NOT EXISTS mention_ignores (
    target_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    snippet TEXT NOT NULL,
    PRIMARY KEY (target_id, source_id, snippet)
  )`,
];

// Home rows marked Not relevant (lib/feed/mutes.ts). Synced (lib/sync/tables.ts): a row hidden on one device is hidden
// on all, and every device's MCP tells its AI clients. Rows are only added or deleted, never edited.
const MIGRATION_019 = [
  `CREATE TABLE IF NOT EXISTS feed_mutes (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    who TEXT NOT NULL,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

/** sync_meta: the version of the per-object heals this database has had. Bump it when one is added or changed. */
const OBJECT_HEALS_KEY = 'object_heals';
const OBJECT_HEALS_VERSION = '1';

export async function runMigrations(db: SqlClient, opts: { schemaOnly?: boolean } = {}): Promise<void> {
  // First: a database a newer Annoto wrote stops here, before this version writes anything (dataFormat.ts).
  await stampDataFormat(db);
  for (const stmt of [...MIGRATION_001, ...MIGRATION_002, ...MIGRATION_003, ...MIGRATION_004, ...MIGRATION_005, ...MIGRATION_006, ...MIGRATION_008, ...MIGRATION_009, ...MIGRATION_010, ...MIGRATION_011, ...MIGRATION_012, ...MIGRATION_013, ...MIGRATION_014, ...MIGRATION_015, ...MIGRATION_016, ...MIGRATION_017, ...MIGRATION_018, ...MIGRATION_019, ...VERSION_TABLES, ...AI_CHANGE_TABLES, ...MEANING_TABLES]) {
    await db.execute(stmt);
  }
  await ensureColumn(db, 'object_types', 'properties', 'TEXT');
  await ensureColumn(db, 'object_types', 'template', 'TEXT');
  await ensureColumn(db, 'queries', 'view_mode', "TEXT NOT NULL DEFAULT 'list'");
  await ensureColumn(db, 'queries', 'group_by', 'TEXT');
  await ensureColumn(db, 'queries', 'owner_type_id', 'TEXT');
  await ensureColumn(db, 'queries', 'type_ids', 'TEXT');
  await ensureColumn(db, 'queries', 'match_mode', "TEXT NOT NULL DEFAULT 'all'");
  await ensureColumn(db, 'tags', 'color', 'TEXT');
  await ensureColumn(db, 'objects', 'inbox', 'INTEGER NOT NULL DEFAULT 0');
  // Favorites (#28): the starred object's place in the sidebar list; NULL = not starred. Nullable, so it syncs additively.
  await ensureColumn(db, 'objects', 'favorite_position', 'REAL');
  // Earlier builds of the sync branch created sync_rows without it.
  await ensureColumn(db, 'sync_rows', 'ahead', 'INTEGER');
  await migrateFeedKinds(db);
  // A Home ask snoozed until tomorrow: when it comes back; NULL = not snoozed. Nullable, so it syncs additively.
  await ensureColumn(db, 'feed_items', 'snoozed_until', 'TEXT');
  // Whose account a source was read from, as the AI said; NULL = it did not. Nullable, so it syncs additively.
  await ensureColumn(db, 'feed_sync', 'account', 'TEXT');
  await ensureSearchIndex(db);
  await installSyncTriggers(db);
  // A device joining an existing vault creates the schema only; rows arrive by sync. It still records the columns
  // its first pull lands in (P2-R9): an update before its first full run then absorbs what those rows carry.
  if (opts.schemaOnly) {
    if (!(await getMeta(db, SYNCED_COLUMNS_KEY))) await absorbCarriedColumns(db); // with no snapshot: saves it only
    await compactDatabase(db); // switched while empty, before the first pull fills it
    return;
  }
  // Heal any pre-existing duplicate builtins (e.g. from a historical check-then-act
  // seed race under React StrictMode) before seeding, so seeds become no-ops.
  await dedupeBuiltinTypes(db);
  await seedPageType(db);
  await seedDailyNoteType(db);
  await seedDailyTemplate(db);
  await iconizeDailyTemplates(db);
  // Remove the seeded Tasks query first (it references the builtin Task type),
  // then demote the builtin Task type so it becomes a plain custom type.
  // Order matters: delete the query before demotion so the WHERE clause matches.
  await removeSeededTasksQuery(db);
  await demoteTaskType(db);
  // The heals that read every note, once per OBJECT_HEALS_VERSION: at every start they cost minutes in a browser
  // over a large vault (M7). Saves and pulls keep docs and links right from then on (derived.ts).
  if ((await getMeta(db, OBJECT_HEALS_KEY)) !== OBJECT_HEALS_VERSION) {
    await foldBlocksToObjectDocs(db);
    // Heal duplicate taskItem ids (Enter-split/paste cloned the id attr — #70).
    // Must run after the fold so block-era docs are healed too.
    await healDuplicateTodoIds(db);
    await rebuildLinksFromDocs(db);
    await setMeta(db, OBJECT_HEALS_KEY, OBJECT_HEALS_VERSION);
  }
  // After the links rebuild, so "is anything pointing at it" is accurate.
  await pruneEmptyDailyNotes(db);
  // Before the compaction, so the pages it frees leave the file at this start; the attachments first, so the purge
  // and the sweep see what the Trash still uses.
  await moveBackTrashedAttachments(db);
  await purgeExpiredTrash(db);
  await pruneClosedFeedItems(db);
  // After the purge, so the versions of what it deleted go too.
  await pruneVersions(db);
  await pruneAiChanges(db);
  // After the heals and the prune, so it judges the docs as they stay; at most once a day.
  await sweepAttachments(db);
  // After the sweep: the first switch's VACUUM then rewrites the file without what it deleted, to the last byte.
  await compactDatabase(db);
  // Heal any pre-existing duplicate relation rows (from the historical non-atomic
  // DELETE+INSERT race under React StrictMode) THEN add the UNIQUE guard. Unlike
  // `links`, the relations index is never rebuilt on boot, so stale duplicates
  // would otherwise persist forever in the "Related" / linked-references list.
  await dedupeRelations(db);
  await portQueriesToCollectionDefs(db);
  await seedBuiltinCollections(db);
  await healInboxFilter(db);
  await healTasksFilter(db);
  // Last, before the app can write: a column this version adds takes the value sync carried for it (spec §8).
  await absorbCarriedColumns(db);
}

/** auto_vacuum = INCREMENTAL: freed pages can go back to the file system (PRAGMA incremental_vacuum). */
const AUTO_VACUUM_INCREMENTAL = 2;

/** Hands the file's free pages back, so deleted audio leaves the file and the file shrinks. A database from before is
 *  switched to incremental auto-vacuum first, by one VACUUM (seconds on a large vault, once). The pragma and the VACUUM
 *  go in one execute: the desktop driver is a pool, and both must run on one connection. Each start also frees what a
 *  delete left: a pooled connection opened before the switch still saw no auto-vacuum (AttachmentRepo.remove). */
async function compactDatabase(db: SqlClient): Promise<void> {
  try {
    const [row] = await db.select<{ auto_vacuum: number }>('PRAGMA auto_vacuum');
    const switched = row?.auto_vacuum === AUTO_VACUUM_INCREMENTAL;
    await db.execute(switched ? 'PRAGMA incremental_vacuum' : `PRAGMA auto_vacuum = ${AUTO_VACUUM_INCREMENTAL}; VACUUM`);
  } catch (e) {
    console.warn('[annoto] compacting the database failed; the next start tries again:', e);
  }
}

/** One-time heal: older DBs seeded the `inbox` collection_def with the retired
 *  derived `uncatalogued` pseudo-prop. Rewrite that stale filter to the canonical
 *  `inbox checked` from the seed. Scoped to the untouched builtin row (LIKE guard)
 *  so a user-edited filter is never clobbered. */
async function healInboxFilter(db: SqlClient): Promise<void> {
  const inbox = BUILTIN_COLLECTIONS.find((c) => c.id === 'inbox');
  if (!inbox) return;
  await db.execute(
    `UPDATE collection_defs SET filter = ?
       WHERE id = 'inbox' AND filter LIKE '%uncatalogued%'`,
    [JSON.stringify(inbox.filter)],
  );
}

/** One-time heal: older DBs seeded the `tasks` collection_def with a `state
 *  unchecked` filter, which hid done tasks from every surface (empty Board Done
 *  column, no agenda Done section). Rewrite to the canonical no-rules filter.
 *  Exact-match on the pristine seeded JSON so a user-edited filter is never
 *  clobbered. */
async function healTasksFilter(db: SqlClient): Promise<void> {
  const tasks = BUILTIN_COLLECTIONS.find((c) => c.id === 'tasks');
  if (!tasks) return;
  const staleSeed = JSON.stringify({
    id: 'g-tasks', op: 'and',
    rules: [{ id: 'r-tasks', prop: 'state', cmp: 'unchecked' }],
  });
  await db.execute(
    `UPDATE collection_defs SET filter = ?
       WHERE id = 'tasks' AND filter = ?`,
    [JSON.stringify(tasks.filter), staleSeed],
  );
}

// Collapse duplicate (source, property, target) relation rows to one, then add a
// UNIQUE index so INSERT OR IGNORE keeps the index idempotent. Dedupe MUST run
// before the index is created — CREATE UNIQUE INDEX fails on existing duplicates.
async function dedupeRelations(db: SqlClient): Promise<void> {
  await db.execute(
    `DELETE FROM relations WHERE rowid NOT IN (
       SELECT MIN(rowid) FROM relations
       GROUP BY source_object_id, source_property_id, target_object_id
     )`,
  );
  await db.execute(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_relations_source_prop_target
       ON relations(source_object_id, source_property_id, target_object_id)`,
  );
}

// Re-stamp duplicate (or missing) taskItem ids across ALL docs with one shared
// seen-set, so ids end up globally unique — cycleTodo/setTodoState resolve todos
// by id, and duplicates made a checkbox click flip the wrong todos (#70).
// Idempotent: after the first heal there are no duplicates and no doc is rewritten.
async function healDuplicateTodoIds(db: SqlClient): Promise<void> {
  const docRepo = createObjectDocRepo(db);
  const seen = new Set<string>();
  for (const { objectId, doc } of await docRepo.all()) {
    const healed = dedupeTodoIds(doc, seen);
    if (healed) await docRepo.save(objectId, healed);
  }
}

// Rebuild the object-anchored links index from every migrated doc. Safe to run
// every boot — syncForObject replaces each source object's rows.
async function rebuildLinksFromDocs(db: SqlClient): Promise<void> {
  const linkRepo = createLinkRepo(db);
  const docRepo = createObjectDocRepo(db);
  for (const { objectId, doc } of await docRepo.all()) {
    await linkRepo.syncForObject(objectId, extractLinkEdges(doc));
  }
}

async function foldBlocksToObjectDocs(db: SqlClient): Promise<void> {
  const objectIds = await db.select<{ id: string }>('SELECT id FROM objects');
  const blockRepo = createBlockRepo(db);
  const docRepo = createObjectDocRepo(db);
  for (const { id } of objectIds) {
    const existing = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM object_docs WHERE object_id = ?', [id]);
    if (existing[0].c > 0) continue; // idempotent — already folded
    const blocks = await blockRepo.findByObject(id);
    await docRepo.save(id, blocksToDoc(blocks));
  }
}

/**
 * Collapse duplicate builtin object types (same name, is_builtin=1) down to a single
 * canonical row — the earliest by insertion order — repointing every reference
 * (objects, collections, queries) from the dropped copies to the survivor.
 */
async function dedupeBuiltinTypes(db: SqlClient): Promise<void> {
  const dupes = await db.select<{ name: string }>(
    'SELECT name FROM object_types WHERE is_builtin = 1 GROUP BY name HAVING COUNT(*) > 1',
  );
  for (const { name } of dupes) {
    const rows = await db.select<{ id: string }>(
      'SELECT id FROM object_types WHERE is_builtin = 1 AND name = ? ORDER BY rowid',
      [name],
    );
    const keep = rows[0].id;
    for (const { id } of rows.slice(1)) {
      await db.execute('UPDATE objects SET type_id = ? WHERE type_id = ?', [keep, id]);
      await db.execute('UPDATE collections SET type_id = ? WHERE type_id = ?', [keep, id]);
      await db.execute('UPDATE queries SET type_id = ? WHERE type_id = ?', [keep, id]);
      await db.execute('DELETE FROM object_types WHERE id = ?', [id]);
    }
  }
}

/**
 * Remove the seeded Tasks query (name='Tasks' targeting a builtin Task type).
 * User queries named 'Tasks' that target a different type are not touched.
 * Idempotent: if no such row exists, this is a no-op.
 */
async function removeSeededTasksQuery(db: SqlClient): Promise<void> {
  await db.execute(
    `DELETE FROM queries
     WHERE name = 'Tasks'
       AND type_id IN (SELECT id FROM object_types WHERE name = 'Task' AND is_builtin = 1)`,
  );
}

/**
 * Demote the builtin Task type to a plain custom type (is_builtin = 0).
 * Existing Task objects, their properties, and user-created queries targeting
 * this type are fully preserved — only the builtin flag is cleared.
 * Idempotent: if no builtin 'Task' row exists, this is a no-op.
 */
async function demoteTaskType(db: SqlClient): Promise<void> {
  await db.execute(
    `UPDATE object_types SET is_builtin = 0 WHERE name = 'Task' AND is_builtin = 1`,
  );
}

/**
 * Idempotent builtin-type seed. This is the SINGLE seeding primitive every builtin
 * (current and future) must route through — do not hand-roll a check-then-act
 * COUNT-then-INSERT elsewhere.
 *
 * It seeds with one atomic `INSERT ... SELECT ... WHERE NOT EXISTS` rather than a
 * read-then-write. SQLite serializes writes, so two concurrent invocations (e.g. a
 * React StrictMode double-invoke or two boots racing) can no longer both pass the
 * guard and double-seed: the second statement sees the first's row and inserts nothing.
 * Keying the guard on (name, is_builtin) makes re-seeding the same builtin a no-op.
 */
export async function seedBuiltinType(
  db: SqlClient,
  id: string,
  name: string,
  icon: string,
  color: string,
  properties: string | null,
): Promise<void> {
  const ts = nowIso();
  await db.execute(
    `INSERT INTO object_types (id, name, icon, color, is_builtin, properties, created_at, updated_at)
     SELECT ?, ?, ?, ?, 1, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM object_types WHERE name = ? AND is_builtin = 1)`,
    [id, name, icon, color, properties, ts, ts, name],
  );
}

async function seedPageType(db: SqlClient): Promise<void> {
  await seedBuiltinType(db, 'builtin-type-page', 'Page', 'file-text', 'slate', null);
}

async function seedDailyNoteType(db: SqlClient): Promise<void> {
  await seedBuiltinType(db, 'builtin-type-daily-note', 'Daily Note', 'calendar', 'red', null);
}

// Section icons and captions came after the first seeded templates: give the
// known section headings of saved Daily Note templates their icon (never
// overriding one set) and a caption line (unless one already follows).
async function iconizeDailyTemplates(db: SqlClient): Promise<void> {
  const rows = await db.select<{ id: string; template: string | null }>(
    `SELECT id, template FROM object_types WHERE name = 'Daily Note' AND is_builtin = 1`,
  );
  const textOf = (n: ProseMirrorJSON) => (n.content ?? []).map((c) => c.text ?? '').join('').trim();
  for (const r of rows) {
    const set = parseTemplateSet(r.template);
    if (!set) continue;
    let changed = false;
    const decorate = (doc: ProseMirrorJSON): ProseMirrorJSON => {
      const out: ProseMirrorJSON[] = [];
      const blocks = doc.content ?? [];
      blocks.forEach((n, i) => {
        const name = n.type === 'heading' ? textOf(n) : '';
        if (!SECTION_ICONS[name]) return void out.push(n);
        const icon = n.attrs?.icon ?? SECTION_ICONS[name];
        if (icon !== n.attrs?.icon) changed = true;
        out.push({ ...n, attrs: { ...n.attrs, icon } });
        if (blocks[i + 1]?.attrs?.variant !== 'caption') {
          changed = true;
          out.push({ type: 'paragraph', attrs: { variant: 'caption' }, content: [{ type: 'text', text: SECTION_CAPTIONS[name] }] });
        }
      });
      return { ...doc, content: out };
    };
    const next = { ...set, templates: set.templates.map((t) => ({ ...t, doc: decorate(t.doc) })) };
    if (changed) await db.execute('UPDATE object_types SET template = ? WHERE id = ?', [JSON.stringify(next), r.id]);
  }
}

// Empty daily notes must not exist: browsing used to create one per visited day.
// Remove every daily note whose doc is blank (missing, empty, or an untouched
// template) unless something still references it (link, relation, tag).
async function pruneEmptyDailyNotes(db: SqlClient): Promise<void> {
  const types = await db.select<{ id: string; template: string | null }>(
    `SELECT id, template FROM object_types WHERE name = 'Daily Note' AND is_builtin = 1`,
  );
  const docs = createObjectDocRepo(db);
  for (const type of types) {
    const set = parseTemplateSet(type.template);
    const rows = await db.select<{ id: string }>(
      `SELECT o.id FROM objects o WHERE o.type_id = ?
         AND NOT EXISTS (SELECT 1 FROM links l WHERE l.target_object_id = o.id)
         AND NOT EXISTS (SELECT 1 FROM relations r WHERE r.target_object_id = o.id)
         AND NOT EXISTS (SELECT 1 FROM object_tags t WHERE t.object_id = o.id)`,
      [type.id],
    );
    for (const { id } of rows) {
      const doc = await docs.get(id);
      if (doc && !isBlankDoc(doc, set)) continue;
      await db.execute('DELETE FROM objects WHERE id = ?', [id]); // cascades doc/links/tags
      await db.execute('DELETE FROM search_index WHERE object_id = ?', [id]);
    }
  }
}

// Only a NULL (never set) value is seeded; a user who cleared templates stored ''.
// A bare doc is the single-template format this seed first wrote: upgrade it to
// the set (keeping the user's edited doc as Workday) so Weekly review lands too.
async function seedDailyTemplate(db: SqlClient): Promise<void> {
  const rows = await db.select<{ id: string; template: string | null }>(
    `SELECT id, template FROM object_types WHERE name = 'Daily Note' AND is_builtin = 1`,
  );
  for (const r of rows) {
    let next: string | null = null;
    if (r.template === null) next = JSON.stringify(DAILY_TEMPLATES);
    else if (r.template.startsWith('{"type":"doc"')) {
      const [workday, ...rest] = DAILY_TEMPLATES.templates;
      next = JSON.stringify({ ...DAILY_TEMPLATES, templates: [{ ...workday, doc: JSON.parse(r.template) }, ...rest] });
    }
    if (next) await db.execute('UPDATE object_types SET template = ? WHERE id = ?', [next, r.id]);
  }
}

function viewModeToSurface(vm: string): Surface {
  if (vm === 'kanban') return 'board';
  if (vm === 'table' || vm === 'gallery' || vm === 'list') return vm;
  return 'list';
}

interface PortQueryRow {
  id: string; name: string; type_id: string; type_ids: string | null;
  match_mode: string; filters: string; view_mode: string;
  group_by: string | null; owner_type_id: string | null;
}

async function portQueriesToCollectionDefs(db: SqlClient): Promise<void> {
  const tagRows = await db.select<{ id: string; name: string }>('SELECT id, name FROM tags');
  const tagName = (id: string) => tagRows.find((t) => t.id === id)?.name ?? id;
  const queries = await db.select<PortQueryRow>('SELECT * FROM queries');
  const ts = nowIso();
  for (const q of queries) {
    const cid = 'q:' + q.id;
    let filters: unknown[] = [];
    try { const p = JSON.parse(q.filters); if (Array.isArray(p)) filters = p; } catch { /* keep [] */ }
    let typeIds: string[] = [q.type_id];
    try { const p = JSON.parse(q.type_ids ?? ''); if (Array.isArray(p) && p.length) typeIds = p; } catch { /* keep */ }
    const filterTree = queryToFilterTree(
      { id: q.id, name: q.name, typeIds, matchMode: q.match_mode === 'any' ? 'any' : 'all',
        filters: filters as never, viewMode: 'list', groupBy: null, ownerTypeId: null, createdAt: ts },
      tagName,
    );
    const surface = viewModeToSurface(q.view_mode);
    const view = { id: 'v1', name: surface[0].toUpperCase() + surface.slice(1), surface, ...(q.group_by ? { group: [q.group_by] } : {}) };
    await db.execute(
      `INSERT INTO collection_defs (id,name,icon,color,source,filter,views,owner_type_id,created_at)
       SELECT ?,?,?,?,?,?,?,?,?
       WHERE NOT EXISTS (SELECT 1 FROM collection_defs WHERE id = ?)`,
      [cid, q.name, null, null, JSON.stringify({ entity: 'object', typeIds }),
        JSON.stringify(filterTree), JSON.stringify([view]), q.owner_type_id, ts, cid],
    );
  }
}

async function seedBuiltinCollections(db: SqlClient): Promise<void> {
  const ts = nowIso();
  for (const c of BUILTIN_COLLECTIONS) {
    await db.execute(
      `INSERT INTO collection_defs (id,name,icon,color,source,filter,views,owner_type_id,created_at)
       SELECT ?,?,?,?,?,?,?,?,?
       WHERE NOT EXISTS (SELECT 1 FROM collection_defs WHERE id = ?)`,
      [c.id, c.name, c.icon, c.color, JSON.stringify(c.source),
        JSON.stringify(c.filter), JSON.stringify(c.views), null, ts, c.id],
    );
  }
}

