import { describe, it, expect } from 'vitest';
import type { SqlClient } from './SqlClient';
import { createTestClient } from './testClient';
import { migrateFeedKinds, runMigrations, seedBuiltinType } from './migrations';
import { createObjectRepo } from './ObjectRepo';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createBlockRepo } from './BlockRepo';
import { createObjectDocRepo } from './ObjectDocRepo';
import { newId, nowIso } from './ids';


/** Runs the migrations again as on a database from before the per-object heals' mark (M7), so they run. */
async function rerunAsLegacy(db: SqlClient): Promise<void> {
  await db.execute("DELETE FROM sync_meta WHERE key = 'object_heals'");
  await runMigrations(db);
}

describe('runMigrations', () => {
  it('creates the three tables', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const tables = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
    );
    const names = tables.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['blocks', 'object_types', 'objects']));
  });

  it('seeds only Page and Daily Note as builtin types (Task no longer seeded)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const types = await db.select<{ name: string; is_builtin: number }>(
      'SELECT name, is_builtin FROM object_types ORDER BY name',
    );
    expect(types).toEqual([
      { name: 'Daily Note', is_builtin: 1 },
      { name: 'Page', is_builtin: 1 },
    ]);
  });

  it('is idempotent (running twice does not duplicate the seed)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db);
    const types = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM object_types');
    expect(types[0].c).toBe(2);
  });

  // Issue #42 — the general builtin-seed helper must be idempotent for ANY future
  // builtin, not just the ones wired today. Seeding the same builtin twice (e.g. a
  // React StrictMode double-invoke / two concurrent boots) must yield exactly one row.
  it('seedBuiltinType seeds exactly one row when invoked twice (StrictMode-safe)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await Promise.all([
      seedBuiltinType(db, 'bm', 'Bookmark', 'globe', 'blue', null),
      seedBuiltinType(db, 'bm', 'Bookmark', 'globe', 'blue', null),
    ]);
    const rows = await db.select<{ c: number }>(
      "SELECT COUNT(*) AS c FROM object_types WHERE name = 'Bookmark' AND is_builtin = 1",
    );
    expect(rows[0].c).toBe(1);
  });

  it('heals a database polluted with duplicate builtin types, repointing references', async () => {
    const db = createTestClient();
    await runMigrations(db);

    // Simulate a check-then-act race that seeded a second builtin "Page" type,
    // then created data (object + query) against the soon-to-be-dropped copy.
    const ts = nowIso();
    const keepId = (
      await db.select<{ id: string }>("SELECT id FROM object_types WHERE name='Page' AND is_builtin=1")
    )[0].id;
    const dupId = newId();
    await db.execute(
      `INSERT INTO object_types (id, name, icon, color, is_builtin, properties, created_at, updated_at)
       VALUES (?, 'Page', 'file-text', 'slate', 1, NULL, ?, ?)`,
      [dupId, ts, ts],
    );
    const objId = newId();
    await db.execute(
      `INSERT INTO objects (id, type_id, title, created_at, updated_at) VALUES (?, ?, 'A page', ?, ?)`,
      [objId, dupId, ts, ts],
    );
    const qId = newId();
    await db.execute(
      `INSERT INTO queries (id, name, type_id, filters, created_at) VALUES (?, 'My Pages', ?, '[]', ?)`,
      [qId, dupId, ts],
    );

    await runMigrations(db);

    // Exactly one builtin "Page" type survives, and it is the original.
    const pageTypes = await db.select<{ id: string }>(
      "SELECT id FROM object_types WHERE name='Page' AND is_builtin=1",
    );
    expect(pageTypes.map((t) => t.id)).toEqual([keepId]);

    // The object created against the dropped copy is repointed to the survivor.
    const obj = await db.select<{ type_id: string }>('SELECT type_id FROM objects WHERE id=?', [objId]);
    expect(obj[0].type_id).toBe(keepId);

    // The query is also repointed to the survivor.
    const q = await db.select<{ type_id: string }>('SELECT type_id FROM queries WHERE id=?', [qId]);
    expect(q[0].type_id).toBe(keepId);
  });

  it('creates the links table with indexes', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const tables = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
    );
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['links']));
  });

  it('adds the properties column to object_types', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const cols = await db.select<{ name: string }>('PRAGMA table_info(object_types)');
    expect(cols.map((c) => c.name)).toContain('properties');
  });

  it('migrations are idempotent (running twice does not throw)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db);
    const cols = await db.select<{ name: string }>('PRAGMA table_info(object_types)');
    expect(cols.filter((c) => c.name === 'properties')).toHaveLength(1);
  });

  it('creates the relations table with indexes', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const tables = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
    );
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['relations']));
    const idx = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='relations'",
    );
    expect(idx.map((i) => i.name)).toEqual(
      expect.arrayContaining(['idx_relations_target', 'idx_relations_source']),
    );
  });

  it('creates the tags and object_tags tables with an index', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const tables = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
    );
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['tags', 'object_tags']));
    const idx = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='object_tags'",
    );
    expect(idx.map((i) => i.name)).toContain('idx_object_tags_tag');
  });

  it('adds tags.color column, idempotently', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db); // idempotent
    const cols = await db.select<{ name: string }>('PRAGMA table_info(tags)');
    expect(cols.map((c) => c.name)).toContain('color');
    // legacy rows read back with NULL color
    await db.execute(`INSERT INTO tags (id, name, created_at) VALUES ('t1', 'reading', '2026-01-01')`);
    const rows = await db.select<{ color: string | null }>(`SELECT color FROM tags WHERE id = 't1'`);
    expect(rows[0].color).toBeNull();
  });
});

describe('migration 005 — collections', () => {
  it('creates collections and collection_objects tables (idempotent)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db); // re-run must not throw
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    const obj = await createObjectRepo(db).create({ typeId, title: 'A' });
    const cid = newId();
    await db.execute('INSERT INTO collections (id, name, type_id, created_at) VALUES (?, ?, ?, ?)', [cid, 'Faves', typeId, nowIso()]);
    await db.execute('INSERT INTO collection_objects (collection_id, object_id, position) VALUES (?, ?, ?)', [cid, obj.id, 1]);
    const rows = await db.select<{ object_id: string }>('SELECT object_id FROM collection_objects WHERE collection_id = ?', [cid]);
    expect(rows.map((r) => r.object_id)).toEqual([obj.id]);
  });

  it('cascades membership when an object is deleted', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    const obj = await createObjectRepo(db).create({ typeId, title: 'A' });
    const cid = newId();
    await db.execute('INSERT INTO collections (id, name, type_id, created_at) VALUES (?, ?, ?, ?)', [cid, 'C', typeId, nowIso()]);
    await db.execute('INSERT INTO collection_objects (collection_id, object_id, position) VALUES (?, ?, ?)', [cid, obj.id, 1]);
    await db.execute('DELETE FROM objects WHERE id = ?', [obj.id]);
    const rows = await db.select('SELECT * FROM collection_objects WHERE collection_id = ?', [cid]);
    expect(rows).toHaveLength(0);
  });

  it('cascades membership when a collection is deleted', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    const obj = await createObjectRepo(db).create({ typeId, title: 'A' });
    const cid = newId();
    await db.execute('INSERT INTO collections (id, name, type_id, created_at) VALUES (?, ?, ?, ?)', [cid, 'C', typeId, nowIso()]);
    await db.execute('INSERT INTO collection_objects (collection_id, object_id, position) VALUES (?, ?, ?)', [cid, obj.id, 1]);
    await db.execute('DELETE FROM collections WHERE id = ?', [cid]);
    const rows = await db.select('SELECT * FROM collection_objects WHERE collection_id = ?', [cid]);
    expect(rows).toHaveLength(0);
  });

  it('rejects a duplicate collection name within the same type (case-insensitive)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    await db.execute('INSERT INTO collections (id, name, type_id, created_at) VALUES (?, ?, ?, ?)', [newId(), 'Faves', typeId, nowIso()]);
    await expect(
      db.execute('INSERT INTO collections (id, name, type_id, created_at) VALUES (?, ?, ?, ?)', [newId(), 'faves', typeId, nowIso()]),
    ).rejects.toThrow();
  });
});

describe('migration 007 — query view mode', () => {
  it('adds view_mode (default list) and group_by columns, idempotently', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db);
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    await db.execute('INSERT INTO queries (id, name, type_id, filters, created_at) VALUES (?, ?, ?, ?, ?)', [newId(), 'Q', typeId, '[]', nowIso()]);
    const rows = await db.select<{ view_mode: string; group_by: string | null }>("SELECT view_mode, group_by FROM queries WHERE name = 'Q'");
    expect(rows[0].view_mode).toBe('list');
    expect(rows[0].group_by).toBeNull();
  });

  it('adds queries.type_ids and queries.match_mode, idempotently', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db);
    const cols = await db.select<{ name: string }>('PRAGMA table_info(queries)');
    const names = cols.map((c) => c.name);
    expect(names).toContain('type_ids');
    expect(names).toContain('match_mode');
    // legacy row: NULL type_ids, default match_mode
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    await db.execute('INSERT INTO queries (id, name, type_id, filters, created_at) VALUES (?, ?, ?, ?, ?)', [newId(), 'Q', typeId, '[]', nowIso()]);
    const rows = await db.select<{ type_ids: string | null; match_mode: string }>(`SELECT type_ids, match_mode FROM queries WHERE name = 'Q'`);
    expect(rows[0].type_ids).toBeNull();
    expect(rows[0].match_mode).toBe('all');
  });
});

describe('migration 008 — object_docs', () => {
  it('creates the object_docs table', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const cols = await db.select<{ name: string }>('PRAGMA table_info(object_docs)');
    expect(cols.map((c) => c.name)).toEqual(expect.arrayContaining(['object_id', 'doc', 'updated_at']));
  });

  it('folds existing blocks into an object_docs doc (idempotent)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const types = createObjectTypeRepo(db);
    const objects = createObjectRepo(db);
    const blocks = createBlockRepo(db);
    const pageType = (await types.findAll()).find((t) => t.name === 'Page')!;
    const obj = await objects.create({ typeId: pageType.id });
    const h = await blocks.create({ objectId: obj.id, parentBlockId: null, afterBlockId: null, type: 'heading',
      content: { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Title' }] }] }, attrs: { level: 1 } } });
    await blocks.create({ objectId: obj.id, parentBlockId: null, afterBlockId: h.id, type: 'paragraph',
      content: { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'body' }] }] } } });

    // re-run migrations → fold happens
    await rerunAsLegacy(db);
    const docRepo = createObjectDocRepo(db);
    const doc = await docRepo.get(obj.id);
    expect(doc?.content?.map((n) => n.type)).toEqual(['heading', 'paragraph']);

    // idempotent: a second run does not duplicate or overwrite
    await runMigrations(db);
    const again = await docRepo.get(obj.id);
    expect(again?.content?.length).toBe(2);
  });
});

// Issue #70 — Enter-split (and paste) copied taskItem attrs including `id`, so real
// docs hold duplicate todo ids. cycleTodo/setTodoState resolve by id, so a click hit
// the wrong todos. The boot heal must re-stamp duplicates, globally across all docs.
describe('migration — heal duplicate todo ids', () => {
  type PMNode = import('../../types/domain').ProseMirrorJSON;
  const todo = (id: string, text: string, state: 'open' | 'done' = 'open'): PMNode => ({
    type: 'taskItem',
    attrs: { id, checked: state === 'done', state },
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const docOf = (...items: PMNode[]): PMNode => ({ type: 'doc', content: [{ type: 'taskList', content: items }] });
  const idsOf = (doc: { content?: { content?: { attrs?: { id?: unknown } }[] }[] } | null) =>
    (doc?.content?.[0]?.content ?? []).map((i) => i.attrs?.id as string);

  it('re-stamps duplicate ids within a doc, preserving order, text and states', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const objects = createObjectRepo(db);
    const types = createObjectTypeRepo(db);
    const docRepo = createObjectDocRepo(db);
    const pageType = (await types.findAll()).find((t) => t.name === 'Page')!;
    const obj = await objects.create({ typeId: pageType.id });
    await docRepo.save(obj.id, docOf(todo('dup', 'first'), todo('dup', 'second', 'done'), todo('ok', 'third')));

    await rerunAsLegacy(db); // boot heal

    const healed = await docRepo.get(obj.id);
    const ids = idsOf(healed);
    expect(ids[0]).toBe('dup');
    expect(ids[1]).not.toBe('dup');
    expect(ids[2]).toBe('ok');
    expect(new Set(ids).size).toBe(3);
    const items = healed!.content![0].content!;
    expect(items.map((i) => i.attrs?.state)).toEqual(['open', 'done', 'open']);
  });

  it('dedupes ids shared ACROSS docs (cross-doc paste)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const objects = createObjectRepo(db);
    const types = createObjectTypeRepo(db);
    const docRepo = createObjectDocRepo(db);
    const pageType = (await types.findAll()).find((t) => t.name === 'Page')!;
    const a = await objects.create({ typeId: pageType.id });
    const b = await objects.create({ typeId: pageType.id });
    await docRepo.save(a.id, docOf(todo('shared', 'in a')));
    await docRepo.save(b.id, docOf(todo('shared', 'in b')));

    await rerunAsLegacy(db);

    const allIds = [...idsOf(await docRepo.get(a.id)), ...idsOf(await docRepo.get(b.id))];
    expect(new Set(allIds).size).toBe(2);
  });

  it('leaves docs with unique ids untouched (idempotent)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const objects = createObjectRepo(db);
    const types = createObjectTypeRepo(db);
    const docRepo = createObjectDocRepo(db);
    const pageType = (await types.findAll()).find((t) => t.name === 'Page')!;
    const obj = await objects.create({ typeId: pageType.id });
    await docRepo.save(obj.id, docOf(todo('u1', 'a'), todo('u2', 'b')));
    const before = await db.select<{ updated_at: string }>(
      'SELECT updated_at FROM object_docs WHERE object_id = ?', [obj.id]);

    await runMigrations(db);

    expect(idsOf(await docRepo.get(obj.id))).toEqual(['u1', 'u2']);
    const after = await db.select<{ updated_at: string }>(
      'SELECT updated_at FROM object_docs WHERE object_id = ?', [obj.id]);
    expect(after[0].updated_at).toBe(before[0].updated_at); // no gratuitous rewrite
  });
});

describe('migration — objects.inbox column', () => {
  it('adds objects.inbox column, idempotently, default 0', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db);
    const cols = await db.select<{ name: string }>('PRAGMA table_info(objects)');
    expect(cols.map((c) => c.name)).toContain('inbox');
    // legacy row reads back inbox = 0
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    const nowTs = nowIso();
    const legacyId = newId();
    await db.execute(
      `INSERT INTO objects (id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, 'legacy', NULL, ?, ?)`,
      [legacyId, typeId, nowTs, nowTs],
    );
    const rows = await db.select<{ inbox: number }>('SELECT inbox FROM objects WHERE id = ?', [legacyId]);
    expect(rows[0].inbox).toBe(0);
  });
});

describe('migration 016 — sync bookkeeping', () => {
  it('adds sync_rows.ahead to a database from an earlier build of the sync branch', async () => {
    const db = createTestClient();
    // MIGRATION_016 as first written, before the server-ahead mark (R13).
    await db.execute(`CREATE TABLE sync_rows (
      tbl TEXT NOT NULL, pk TEXT NOT NULL, rev INTEGER NOT NULL, hash TEXT NOT NULL, base TEXT, PRIMARY KEY (tbl, pk))`);
    await db.execute(`INSERT INTO sync_rows(tbl, pk, rev, hash, base) VALUES ('objects', '["o1"]', 3, 'h', NULL)`);

    await runMigrations(db);
    await runMigrations(db);

    expect(await db.select('SELECT tbl, rev, ahead FROM sync_rows')).toEqual([{ tbl: 'objects', rev: 3, ahead: null }]);
  });
});

describe('migration 006 — queries', () => {
  it('creates the queries table (idempotent) and round-trips a row', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await runMigrations(db);
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    await db.execute('INSERT INTO queries (id, name, type_id, filters, created_at) VALUES (?, ?, ?, ?, ?)', [newId(), 'Q', typeId, '[]', nowIso()]);
    const rows = await db.select<{ name: string; filters: string }>("SELECT name, filters FROM queries WHERE name = 'Q'");
    expect(rows).toHaveLength(1);
    expect(rows[0].filters).toBe('[]');
  });

  it('cascades queries when the type is deleted', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    await db.execute('INSERT INTO queries (id, name, type_id, filters, created_at) VALUES (?, ?, ?, ?, ?)', [newId(), 'Q', typeId, '[]', nowIso()]);
    await db.execute('DELETE FROM object_types WHERE id = ?', [typeId]);
    // The test's own query (targeting the deleted Page type) cascades away;
    // the seeded Tasks query targets the Task type and is unaffected.
    expect(await db.select("SELECT * FROM queries WHERE name = 'Q'")).toHaveLength(0);
  });
});

describe('pruneEmptyDailyNotes', () => {
  it('removes blank, unreferenced daily notes and keeps written or linked ones', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const types = await createObjectTypeRepo(db).findAll();
    const dailyId = types.find((t) => t.name === 'Daily Note')!.id;
    const pageId = types.find((t) => t.name === 'Page')!.id;
    const objects = createObjectRepo(db);
    const docs = createObjectDocRepo(db);
    const empty = await objects.create({ typeId: dailyId, title: '2026-01-01' });
    const scaffold = await objects.create({ typeId: dailyId, title: '2026-01-02' });
    await docs.save(scaffold.id, types.find((t) => t.id === dailyId)!.templates!.templates[0].doc);
    const written = await objects.create({ typeId: dailyId, title: '2026-01-03' });
    await docs.save(written.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] });
    const linked = await objects.create({ typeId: dailyId, title: '2026-01-04' });
    const page = await objects.create({ typeId: pageId, title: 'Refs' });
    await docs.save(page.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: linked.id, label: 'x' } }] }] });

    await rerunAsLegacy(db);

    const left = new Set((await objects.findAll()).map((o) => o.id));
    expect(left.has(empty.id)).toBe(false);
    expect(left.has(scaffold.id)).toBe(false);
    expect(left.has(written.id)).toBe(true);
    expect(left.has(linked.id)).toBe(true);
  });

  it('marks legacy clickup rows as tasks once', async () => {
    const db = createTestClient();
    // The feed table as migration 013 created it, before kinds existed.
    await db.execute(`CREATE TABLE feed_items (id TEXT PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL,
      who TEXT, where_label TEXT, url TEXT, urgency TEXT NOT NULL, rank INTEGER NOT NULL, occurred_at TEXT NOT NULL,
      last_activity_at TEXT NOT NULL, due TEXT, status TEXT NOT NULL DEFAULT 'open', converted_ref TEXT, closed_at TEXT,
      updated_at TEXT NOT NULL, UNIQUE (source, external_id))`);
    const row = (id: string, source: string) => db.execute(
      `INSERT INTO feed_items (id, source, external_id, title, urgency, rank, occurred_at, last_activity_at, updated_at)
       VALUES (?, ?, ?, 't', 'today', 0, '2026-10-18T08:00:00.000Z', '2026-10-18T08:00:00.000Z', '2026-10-18T08:00:00.000Z')`,
      [id, source, id],
    );
    await row('c', 'clickup');
    await row('s', 'slack');
    await migrateFeedKinds(db);
    await migrateFeedKinds(db);
    const kinds = async () => Object.fromEntries((await db.select<{ id: string; kind: string }>('SELECT id, kind FROM feed_items')).map((r) => [r.id, r.kind]));
    expect(await kinds()).toEqual({ c: 'task', s: 'ask' });
    await db.execute("UPDATE feed_items SET kind = 'ask' WHERE id = 'c'");
    await migrateFeedKinds(db);
    expect((await kinds()).c).toBe('ask');
  });

  it('the update deletes the audio deleted meetings left behind, once', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const pageTypeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
    const note = await createObjectRepo(db).create({ typeId: pageTypeId, title: 'Weekly sync' });
    const audio = async (id: string) => db.execute(
      "INSERT INTO attachments (id, name, mime, size, data, created_at) VALUES (?, 'm.webm', 'audio/webm', 3, 'AAEC', ?)",
      [id, nowIso()],
    );
    await audio('kept-audio');
    await audio('left-behind');
    await createObjectDocRepo(db).save(note.id, { type: 'doc', content: [{ type: 'meetingRecording', attrs: { attachmentId: 'kept-audio' } }] });
    const ids = async () => (await db.select<{ id: string }>('SELECT id FROM attachments ORDER BY id')).map((r) => r.id);

    // A database from before the sweep.
    await db.execute("DELETE FROM sync_meta WHERE key = 'attachment_sweep'");
    await runMigrations(db);
    expect(await ids()).toEqual(['kept-audio']);

    // Later starts leave attachments to the delete that removes their note.
    await audio('since-then');
    await runMigrations(db);
    expect(await ids()).toEqual(['kept-audio', 'since-then']);
  });

  it('finishes the feed-kinds migration after a crash between its steps', async () => {
    const db = createTestClient();
    await db.execute(`CREATE TABLE feed_items (id TEXT PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL,
      who TEXT, where_label TEXT, url TEXT, urgency TEXT NOT NULL, rank INTEGER NOT NULL, occurred_at TEXT NOT NULL,
      last_activity_at TEXT NOT NULL, due TEXT, status TEXT NOT NULL DEFAULT 'open', converted_ref TEXT, closed_at TEXT,
      updated_at TEXT NOT NULL, UNIQUE (source, external_id))`);
    // The first ALTER ran, then the app died.
    await db.execute("ALTER TABLE feed_items ADD COLUMN kind TEXT NOT NULL DEFAULT 'ask'");
    await migrateFeedKinds(db);
    const cols = (await db.select<{ name: string }>('PRAGMA table_info(feed_items)')).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['kind', 'data']));
  });
});

