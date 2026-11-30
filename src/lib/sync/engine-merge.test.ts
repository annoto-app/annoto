// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import type { SqlClient } from '../db/SqlClient';
import type { ProseMirrorJSON } from '../../types/domain';
import { createVaultKeys, rowId, sealRow, toB64, type VaultKeys } from './crypto';
import { encodePk } from './tables';
import type { SyncTransport } from './transport';
import { TEST_VAULTS, closeTestVaults, type TestVaultKind } from './testVaults';
import { MAX_STALE_RETRIES, createSyncEngine, type AppliedChange, type SyncEngine } from './engine';
import { rebuildDerived } from './derived';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;

const p = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const h = (text: string): ProseMirrorJSON => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });
const doc = (...content: ProseMirrorJSON[]): string => JSON.stringify({ type: 'doc', content });
const texts = (text: string): string[] =>
  (JSON.parse(text) as ProseMirrorJSON).content!.map((n) => String(n.content?.[0]?.text));

interface Device {
  db: SqlClient;
  engine: SyncEngine;
}

/** Two devices on one fresh vault of `kind`, each pushing and pulling through `wrap(transport)`; with `derived`,
 *  each rebuilds its derived data (search index, links, relations) the way the app does. */
const setupOn = (kind: TestVaultKind) => async (wrap: (t: SyncTransport) => SyncTransport = (t) => t, derived = false) => {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = await kind.open();
  await transport.putVault(keyring); // the server takes pushes for a vault only (P2-R24)
  const device = async (deviceId: string): Promise<Device> => {
    const db = createTestClient();
    await runMigrations(db);
    const onApplied = derived ? (c: AppliedChange[]) => rebuildDerived(createRepos(db), c, db) : undefined;
    return { db, engine: createSyncEngine({ db, transport: wrap(transport), keys, deviceId, blobs: true, onApplied }) };
  };
  return { keys, transport, a: await device('mac'), b: await device('phone') };
};

/** `rounds` cycles of every device, in the order given. */
async function cycles(rounds: number, ...devices: Device[]): Promise<void> {
  for (let i = 0; i < rounds; i++) for (const d of devices) await d.engine.cycle();
}

async function createObject(db: SqlClient, id: string, title: string, body: string): Promise<void> {
  await db.execute(
    "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES (?, 'builtin-type-page', ?, 't0', 't0')",
    [id, title],
  );
  await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, ?, 't0')", [id, body]);
}

const objectRows = (db: SqlClient, id: string) => db.select('SELECT * FROM objects WHERE id = ?', [id]);
const docRows = (db: SqlClient, id: string) =>
  db.select<{ object_id: string; doc: string; updated_at: string }>('SELECT * FROM object_docs WHERE object_id = ?', [id]);
const tagLinks = (db: SqlClient) => db.select('SELECT object_id, tag_id FROM object_tags ORDER BY tag_id');
const rowIdOf = (keys: VaultKeys, tbl: string, ...pk: unknown[]) => rowId(keys, tbl, encodePk(pk));
const dirtyFor = async (db: SqlClient, id: string) =>
  (await db.select<{ tbl: string }>('SELECT tbl FROM sync_dirty WHERE pk = ? ORDER BY tbl', [encodePk([id])])).map(
    (r) => r.tbl,
  );

/** Every row of the note `id` (object, doc, tag links) is the same on both devices. */
async function expectSameNote(a: Device, b: Device, id: string): Promise<void> {
  expect(await objectRows(a.db, id)).toEqual(await objectRows(b.db, id));
  expect(await docRows(a.db, id)).toEqual(await docRows(b.db, id));
  expect(await tagLinks(a.db)).toEqual(await tagLinks(b.db));
}

// Every test runs on the in-memory transport and on the real server over HTTP (spec §15).
describe.each(TEST_VAULTS)('sync engine: stale pushes ($name)', (kind) => {
  const setup = setupOn(kind);
  afterEach(closeTestVaults);

  it('a column the agreed base lacks counts as its default: an untouched side takes the other side\'s value', async () => {
    const { a, b } = await setup();
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'reading', 't0')");
    await cycles(1, a, b);
    // The base b agreed was taken before tags had a colour (an older version of Annoto wrote it).
    await b.db.execute("UPDATE sync_rows SET base = json_remove(base, '$.color') WHERE tbl = 'tags'");
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
    await a.engine.cycle();
    await b.db.execute("UPDATE tags SET name = 'Reading' WHERE id = 't1'");
    await b.engine.cycle();

    expect(await b.db.select('SELECT name, color FROM tags')).toEqual([{ name: 'Reading', color: 'red' }]);
    expect(await b.db.select("SELECT * FROM sync_conflicts WHERE tbl = 'tags'")).toEqual([]);
  });

  it("a push cut after its merge wrote a row still has that row's derived data rebuilt by the next pull", async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Start', doc(p('body')));
    await cycles(1, a, b);
    await a.db.execute("UPDATE objects SET title = 'Title from the mac', updated_at = 't1' WHERE id = 'o1'");
    await a.engine.push();
    await b.db.execute(`UPDATE objects SET properties = '{"status":"done"}', updated_at = 't2' WHERE id = 'o1'`);
    const told: string[][] = [];
    let cut = true;
    const onApplied = async (changes: AppliedChange[]) => {
      if (cut) throw new Error('the tab closed');
      told.push(changes.map((c) => `${c.tbl} ${JSON.stringify(c.pk)}`));
    };
    const engine = createSyncEngine({ db: b.db, transport, keys, deviceId: 'phone', blobs: true, onApplied });

    await expect(engine.push()).rejects.toThrow('the tab closed'); // the merge wrote o1, then the tab closed
    cut = false;
    await engine.pull();

    expect(told.flat()).toContain('objects ["o1"]');
  });

  it('edits to different fields of one object both survive', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Start', doc(p('body')));
    await cycles(1, a, b);
    await a.db.execute("UPDATE objects SET title = 'Title from the mac', updated_at = 't1' WHERE id = 'o1'");
    await b.db.execute(`UPDATE objects SET properties = '{"status":"done"}', updated_at = 't2' WHERE id = 'o1'`);

    await cycles(2, a, b);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toMatchObject([
        { title: 'Title from the mac', properties: '{"status":"done"}' },
      ]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it('both sides writing in the same new daily make one note', async () => {
    const { a, b } = await setup();
    const id = 'daily-2026-11-07';
    for (const [d, line] of [
      [a, 'mac'],
      [b, 'phone'],
    ] as const) {
      await d.db.execute(
        "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES (?, 'builtin-type-daily-note', '2026-11-07', 't0', 't0')",
        [id],
      );
      await d.db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, ?, 't0')", [id, doc(h('Notes'), p(line))]);
    }

    await cycles(2, a, b);

    await expectSameNote(a, b, id);
    expect(await objectRows(a.db, id)).toHaveLength(1);
    const [daily] = await docRows(a.db, id);
    const blocks = texts(daily.doc);
    for (const line of ['Notes', 'mac', 'phone']) expect(blocks.filter((t) => t === line)).toHaveLength(1);
  });

  it('a paragraph a stale push merged in is searchable on the merging device', async () => {
    const { a, b } = await setup(undefined, true);
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    await a.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [
      doc(p('draft'), p('zanzibar from the mac')),
    ]);
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't2' WHERE object_id = 'o1'", [
      doc(p('lisbon from the phone'), p('draft')),
    ]);
    await a.engine.cycle();

    expect((await b.engine.cycle()).push).toMatchObject({ merged: 1, conflicts: 0, rejected: [] });

    const [merged] = await docRows(b.db, 'o1');
    expect(texts(merged.doc)).toEqual(['lisbon from the phone', 'draft', 'zanzibar from the mac']);
    const search = createRepos(b.db).search;
    expect((await search.search('zanzibar')).map((hit) => hit.objectId)).toEqual(['o1']);
    expect((await search.search('lisbon')).map((hit) => hit.objectId)).toEqual(['o1']);
  });

  it('a note a lost delete brings back is searchable on the deleting device, with the edit that beat it', async () => {
    const { a, b } = await setup(undefined, true);
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [
      doc(p('draft'), p('zanzibar from the phone')),
    ]);
    await b.engine.cycle(); // the edit lands first
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");

    await a.engine.cycle(); // the delete goes stale and loses: the merge brings the note and its doc back here

    expect(await objectRows(a.db, 'o1')).toHaveLength(1);
    expect((await createRepos(a.db).search.search('zanzibar')).map((hit) => hit.objectId)).toEqual(['o1']);
  });

  it('an overlapping edit keeps a visible conflict copy', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    const fromMac = doc(p('draft, edited on the mac'));
    const fromPhone = doc(p('draft, edited on the phone'));
    await a.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [fromMac]);
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't2' WHERE object_id = 'o1'", [fromPhone]);

    await a.engine.cycle();
    expect((await b.engine.cycle()).push).toMatchObject({ merged: 1, conflicts: 1, rejected: [] });
    await cycles(1, a, b);

    await expectSameNote(a, b, 'o1');
    expect(await docRows(a.db, 'o1')).toMatchObject([{ doc: fromMac }]);
    for (const d of [a, b]) {
      const copies = await d.db.select<{ tbl: string; pk: string; payload: string; device: string }>(
        "SELECT tbl, pk, payload, device FROM sync_conflicts WHERE kind = 'doc'",
      );
      expect(copies).toHaveLength(1);
      expect(copies[0]).toMatchObject({ tbl: 'object_docs', pk: encodePk(['o1']), device: 'phone' });
      expect(JSON.parse(copies[0].payload)).toEqual(JSON.parse(fromPhone));
    }
  });

  it.each(['editor', 'deleter'] as const)('an edit beats a delete, doc included (the %s pushes first)', async (first) => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    const edited = doc(p('draft'), p('more from the phone'));
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [edited]);

    await (first === 'editor' ? cycles(2, b, a) : cycles(2, a, b));

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toHaveLength(1);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: edited }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it.each(['editor', 'deleter'] as const)(
    'a delete that loses to an edit of the object brings back its doc and tags (the %s pushes first)',
    async (first) => {
      const { a, b } = await setup();
      await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
      await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
      await a.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");
      await cycles(1, a, b);
      await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
      await b.db.execute("UPDATE objects SET title = 'Renamed on the phone', updated_at = 't1' WHERE id = 'o1'");

      await (first === 'editor' ? cycles(2, b, a) : cycles(2, a, b));

      for (const d of [a, b]) {
        expect(await objectRows(d.db, 'o1')).toMatchObject([{ title: 'Renamed on the phone' }]);
        expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: doc(p('draft')) }]);
        expect(await tagLinks(d.db)).toEqual([{ object_id: 'o1', tag_id: 't1' }]);
      }
      await expectSameNote(a, b, 'o1');
    },
  );

  it('a tag added under an object deleted elsewhere arrives once the object comes back', async () => {
    const { keys, a, b } = await setup();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t5', 'Later', 't0')");
    await cycles(1, a, b);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await b.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't5')");
    await b.engine.cycle(); // the link reaches the server
    const { pull } = await a.engine.cycle(); // the delete lands; the link cannot apply without o1
    expect(pull.unapplied).toEqual([await rowIdOf(keys, 'object_tags', 'o1', 't5')]);

    await b.db.execute("UPDATE objects SET title = 'Kept on the phone', updated_at = 't1' WHERE id = 'o1'");
    await cycles(2, b, a);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toMatchObject([{ title: 'Kept on the phone' }]);
      expect(await tagLinks(d.db)).toEqual([{ object_id: 'o1', tag_id: 't5' }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it.each(['fetching the object', 'sending the merge'] as const)(
    'an edit kept over a delete survives a connection lost while %s',
    async (when) => {
      let o1 = '';
      let failing: typeof when | null = null;
      const lost = () => {
        failing = null;
        throw new Error('connection lost');
      };
      const { keys, a, b } = await setup((t) => ({
        ...t,
        row: async (id) => (failing === 'fetching the object' && id === o1 ? lost() : t.row(id)),
        push: async (device, changes) =>
          failing === 'sending the merge' && changes.some((c) => c.rowId === o1) ? lost() : t.push(device, changes),
      }));
      o1 = await rowIdOf(keys, 'objects', 'o1');
      await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
      await cycles(1, a, b);
      const edited = doc(p('draft'), p('more from the phone'));
      await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
      await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [edited]);
      await a.engine.cycle(); // the delete lands

      failing = when;
      await expect(b.engine.cycle()).rejects.toThrow('connection lost');
      await cycles(2, b, a);

      for (const d of [a, b]) {
        expect(await objectRows(d.db, 'o1')).toHaveLength(1);
        expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: edited }]);
      }
      await expectSameNote(a, b, 'o1');
    },
  );

  it('a delete beaten by an edit survives a connection lost while the deleter merges it', async () => {
    let docId = '';
    let failing = false;
    const { keys, a, b } = await setup((t) => ({
      ...t,
      row: async (id) => {
        if (!failing || id !== docId) return t.row(id);
        failing = false;
        throw new Error('connection lost');
      },
    }));
    docId = await rowIdOf(keys, 'object_docs', 'o1');
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    const edited = doc(p('draft'), p('more from the phone'));
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [edited]);
    await b.engine.cycle(); // the edit lands

    failing = true;
    await expect(a.engine.cycle()).rejects.toThrow('connection lost');
    await cycles(2, a, b);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toHaveLength(1);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: edited }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it('a tag re-added elsewhere brings back the note deleted here, doc included', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await a.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");
    await cycles(1, a, b);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await b.db.execute("DELETE FROM object_tags WHERE object_id = 'o1'");
    await b.engine.cycle();
    await b.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");
    await b.engine.cycle();

    await cycles(2, a, b);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toHaveLength(1);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: doc(p('draft')) }]);
      expect(await tagLinks(d.db)).toEqual([{ object_id: 'o1', tag_id: 't1' }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it('an edit saved while a merge runs is merged too, not overwritten', async () => {
    const { keys, transport, a } = await setup();
    const raw = createTestClient();
    await runMigrations(raw);
    let typing: string | null = null;
    const db: SqlClient = {
      select: (sql, params) => raw.select(sql, params),
      execute: async (sql, params) => {
        // The editor saves just before the merge writes its result.
        if (typing && sql.startsWith('UPDATE "objects"')) {
          const save = typing;
          typing = null;
          await raw.execute(save);
        }
        return raw.execute(sql, params);
      },
    };
    const b: Device = { db, engine: createSyncEngine({ db, transport, keys, deviceId: 'phone', blobs: true }) };
    await createObject(a.db, 'o1', 'Start', doc(p('body')));
    await cycles(1, a, b);
    await a.db.execute("UPDATE objects SET title = 'Title from the mac', updated_at = 't1' WHERE id = 'o1'");
    await b.db.execute(`UPDATE objects SET properties = '{"status":"done"}', updated_at = 't2' WHERE id = 'o1'`);
    await a.engine.cycle();

    typing = `UPDATE objects SET properties = '{"due":"friday","status":"done"}', updated_at = 't3' WHERE id = 'o1'`;
    await cycles(2, b, a);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toMatchObject([
        { title: 'Title from the mac', properties: '{"due":"friday","status":"done"}' },
      ]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it('a row that stays stale is reported, the cycle finishes', async () => {
    let o1 = '';
    let sent = 0;
    let fetched = 0;
    const { keys, a } = await setup((t) => ({
      ...t,
      push: async (_device, changes) => {
        sent += changes.filter((c) => c.rowId === o1).length;
        return { results: changes.map((c) => ({ rowId: c.rowId, status: 'stale' as const, rev: 0 })), lastRev: 0 };
      },
      row: async (id) => {
        if (id === o1) fetched += 1;
        return t.row(id);
      },
    }));
    o1 = await rowIdOf(keys, 'objects', 'o1');
    await createObject(a.db, 'o1', 'Never lands', doc(p('x')));

    const { push } = await a.engine.cycle();

    expect(push.rejected).toContain(o1);
    expect(fetched).toBe(MAX_STALE_RETRIES);
    expect(sent).toBe(MAX_STALE_RETRIES + 1);
    expect(await dirtyFor(a.db, 'o1')).toContain('objects');
  });
});

describe.each(TEST_VAULTS)('sync engine: deletes that cascade ($name)', (kind) => {
  const setup = setupOn(kind);
  afterEach(closeTestVaults);

  /** A setup whose push dies, once, on the first request that carries the note `o1` (after `cut()`). */
  async function setupWithCut() {
    let o1 = '';
    let armed = false;
    const env = await setup((t) => ({
      ...t,
      push: async (device, changes) => {
        if (!armed || !changes.some((c) => c.rowId === o1)) return t.push(device, changes);
        armed = false;
        throw new Error('connection lost');
      },
    }));
    o1 = await rowIdOf(env.keys, 'objects', 'o1');
    return { ...env, cut: () => void (armed = true) };
  }

  it('a note whose type was deleted too comes back with its type when its doc was edited elsewhere', async () => {
    const { a, b } = await setup();
    await a.db.execute(
      "INSERT INTO object_types(id, name, is_builtin, created_at, updated_at) VALUES ('type-book', 'Book', 0, 't0', 't0')",
    );
    await a.db.execute(
      "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('o1', 'type-book', 'Dune', 't0', 't0')",
    );
    await a.db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('o1', ?, 't0')", [doc(p('draft'))]);
    await cycles(1, a, b);
    const edited = doc(p('draft'), p('notes from the phone'));
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [edited]);
    await b.engine.cycle();
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.db.execute("DELETE FROM object_types WHERE id = 'type-book'");

    await cycles(2, a, b);

    for (const d of [a, b]) {
      expect(await d.db.select("SELECT id, name FROM object_types WHERE id = 'type-book'")).toEqual([
        { id: 'type-book', name: 'Book' },
      ]);
      expect(await objectRows(d.db, 'o1')).toMatchObject([{ type_id: 'type-book' }]);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: edited }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it.each(['deleter', 'creator'] as const)(
    'a note made offline under a type deleted elsewhere reaches the deleter, type included (the %s syncs first)',
    async (first) => {
      const { a, b } = await setup();
      await a.db.execute(
        "INSERT INTO object_types(id, name, is_builtin, created_at, updated_at) VALUES ('type-book', 'Book', 0, 't0', 't0')",
      );
      await cycles(1, a, b);
      await a.db.execute("DELETE FROM object_types WHERE id = 'type-book'"); // unused here
      await b.db.execute(
        "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('n1', 'type-book', 'Dune', 't1', 't1')",
      );
      await b.db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('n1', ?, 't1')", [doc(p('offline'))]);

      await (first === 'deleter' ? cycles(5, a, b) : cycles(5, b, a));

      for (const d of [a, b]) {
        expect(await d.db.select("SELECT id, name FROM object_types WHERE id = 'type-book'")).toEqual([
          { id: 'type-book', name: 'Book' },
        ]);
        expect(await objectRows(d.db, 'n1')).toMatchObject([{ type_id: 'type-book', title: 'Dune' }]);
        expect(await docRows(d.db, 'n1')).toMatchObject([{ doc: doc(p('offline')) }]);
        expect(await d.db.select("SELECT value FROM sync_meta WHERE key = 'unapplied'")).toEqual([{ value: '[]' }]);
      }
      await expectSameNote(a, b, 'n1');
    },
  );

  it('a note delete waits while its doc delete could not be merged', async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    const edited = doc(p('draft'), p('notes from the phone'));
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [edited]);
    await b.engine.cycle();
    const docId = await rowIdOf(keys, 'object_docs', 'o1');
    transport.corrupt(docId); // the edit cannot be read here, so the merge fails
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");

    const { push } = await a.engine.cycle();
    await b.engine.cycle();

    expect(push.rejected).toEqual([docId]);
    expect(await dirtyFor(a.db, 'o1')).toEqual(['object_docs', 'objects']);
    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await docRows(b.db, 'o1')).toMatchObject([{ doc: edited }]);
  });

  it('a transport error mid-merge leaves the row dirty and the next cycle converges', async () => {
    let o1 = '';
    let failing = false;
    const { keys, a, b } = await setup((t) => ({
      ...t,
      row: async (id) => {
        if (!failing || id !== o1) return t.row(id);
        failing = false;
        throw new Error('connection lost');
      },
    }));
    o1 = await rowIdOf(keys, 'objects', 'o1');
    await createObject(a.db, 'o1', 'Start', doc(p('body')));
    await cycles(1, a, b);
    await a.db.execute("UPDATE objects SET title = 'From the mac', updated_at = 't1' WHERE id = 'o1'");
    await b.db.execute(`UPDATE objects SET properties = '{"status":"done"}', updated_at = 't2' WHERE id = 'o1'`);
    await a.engine.cycle();

    failing = true;
    await expect(b.engine.cycle()).rejects.toThrow('connection lost');
    expect(await dirtyFor(b.db, 'o1')).toContain('objects');

    await cycles(2, b, a);
    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toMatchObject([{ title: 'From the mac', properties: '{"status":"done"}' }]);
    }
    await expectSameNote(a, b, 'o1');
    expect(await dirtyFor(b.db, 'o1')).toEqual([]);
  });

  it('a damaged remote entry met during a merge is reported, not applied, and the cycle finishes', async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Start', doc(p('body')));
    await createObject(a.db, 'o2', 'Other', doc(p('body')));
    await cycles(1, a, b);
    // Another device pushed a forged entry over o1: an upsert with no row.
    const id = await rowIdOf(keys, 'objects', 'o1');
    const forged = { tbl: 'objects', pk: encodePk(['o1']), op: 'upsert', row: null, epoch: 1 };
    const rev = (await transport.row(id))!.rev;
    await transport.push('other', [{ rowId: id, baseRev: rev, ciphertext: toB64(await sealRow(keys, id, forged as never)), blob: false }]);
    await a.db.execute("UPDATE objects SET title = 'Other from the mac', updated_at = 't1' WHERE id = 'o2'");
    await a.engine.cycle();
    await b.db.execute("UPDATE objects SET title = 'Mine', updated_at = 't2' WHERE id = 'o1'");
    await b.db.execute("UPDATE objects SET properties = '{\"x\":1}', updated_at = 't3' WHERE id = 'o2'");

    const report = await b.engine.push();

    expect(report.rejected).toEqual([id]);
    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'Mine' }]);
    expect(await dirtyFor(b.db, 'o1')).toContain('objects');
    expect(await objectRows(b.db, 'o2')).toMatchObject([{ title: 'Other from the mac', properties: '{"x":1}' }]);
  });

  it.each([
    ['names a table this device does not know', { tbl: 'future_table', pk: encodePk(['o1']), op: 'upsert', row: { id: 'o1' }, epoch: 1 }],
    ['is for another row than its id says', { tbl: 'tags', pk: encodePk(['t1']), op: 'upsert', row: { id: 't1', name: 'x' }, epoch: 1 }],
  ])('a stale push whose server entry %s is rejected and left dirty', async (_name, forged) => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Start', doc(p('body')));
    await cycles(1, a, b);
    const id = await rowIdOf(keys, 'objects', 'o1');
    const rev = (await transport.row(id))!.rev;
    await transport.push('other', [{ rowId: id, baseRev: rev, ciphertext: toB64(await sealRow(keys, id, forged as never)), blob: false }]);
    await b.db.execute("UPDATE objects SET title = 'Mine', updated_at = 't2' WHERE id = 'o1'");

    const report = await b.engine.push();

    expect(report.rejected).toEqual([id]);
    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'Mine' }]);
    expect(await dirtyFor(b.db, 'o1')).toContain('objects');
  });

  it('a doc that cannot be read as a document keeps the remote one and copies the local to a conflict', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Start', doc(p('body')));
    await cycles(1, a, b);
    const edited = doc(p('body'), p('from the mac'));
    await a.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [edited]);
    await b.db.execute("UPDATE object_docs SET doc = '[1,2]', updated_at = 't2' WHERE object_id = 'o1'");
    await a.engine.cycle();

    expect((await b.engine.cycle()).push).toMatchObject({ merged: 1, conflicts: 1, rejected: [] });

    expect(await docRows(b.db, 'o1')).toMatchObject([{ doc: edited }]);
    expect(await b.db.select("SELECT kind, payload FROM sync_conflicts WHERE kind = 'doc'")).toEqual([{ kind: 'doc', payload: '[1,2]' }]);
  });

  it('a note delete cut off after its doc tombstone landed leaves the note whole elsewhere', async () => {
    const { a, b, cut } = await setupWithCut();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    cut();
    await expect(a.engine.cycle()).rejects.toThrow('connection lost'); // the doc's tombstone landed, the note's not

    await b.engine.cycle();
    expect(await docRows(b.db, 'o1')).toMatchObject([{ doc: doc(p('draft')) }]);
    await b.db.execute("UPDATE objects SET title = 'Renamed on the phone', updated_at = 't1' WHERE id = 'o1'");
    await b.engine.cycle();
    await cycles(2, a, b);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toMatchObject([{ title: 'Renamed on the phone' }]);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: doc(p('draft')) }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it('a doc whose delete landed comes back after a restart when the note delete loses', async () => {
    const { keys, transport, a, b, cut } = await setupWithCut();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await b.db.execute("UPDATE objects SET title = 'Renamed on the phone', updated_at = 't1' WHERE id = 'o1'");
    await b.engine.cycle(); // the rename lands first, so the note's delete will go stale
    cut();
    await expect(a.engine.cycle()).rejects.toThrow('connection lost'); // the doc's tombstone landed; the app quits

    const restarted: Device = {
      db: a.db,
      engine: createSyncEngine({ db: a.db, transport, keys, deviceId: 'mac', blobs: true }),
    };
    await cycles(2, restarted, b);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toMatchObject([{ title: 'Renamed on the phone' }]);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: doc(p('draft')) }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it('a doc edited elsewhere while its note delete was cut off survives that delete', async () => {
    const { a, b, cut } = await setupWithCut();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    cut();
    await expect(a.engine.cycle()).rejects.toThrow('connection lost'); // the doc's tombstone landed, the note's not
    const edited = doc(p('draft'), p('more from the phone'));
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [edited]);

    await cycles(2, b, a);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toHaveLength(1);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: edited }]);
    }
    await expectSameNote(a, b, 'o1');
  });

  it('a held doc tombstone applies once the note delete arrives', async () => {
    const { keys, a, b, cut } = await setupWithCut();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    cut();
    await expect(a.engine.cycle()).rejects.toThrow('connection lost');
    await b.engine.cycle();
    expect(await docRows(b.db, 'o1')).toHaveLength(1);
    expect(await b.db.select("SELECT value FROM sync_meta WHERE key = 'unapplied'")).toEqual([
      { value: JSON.stringify([await rowIdOf(keys, 'object_docs', 'o1')]) },
    ]);

    await cycles(2, a, b);

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toEqual([]);
      expect(await docRows(d.db, 'o1')).toEqual([]);
      expect(await dirtyFor(d.db, 'o1')).toEqual([]);
    }
    expect(await b.db.select("SELECT value FROM sync_meta WHERE key = 'unapplied'")).toEqual([{ value: '[]' }]);
    expect(await keptBase(a.db)).toBeNull(); // the note's delete settled: the doc's tombstone let go of it
  });

  it('a note deleted on both sides lets go of the doc its delete kept', async () => {
    const { a, b, cut } = await setupWithCut();
    await createObject(a.db, 'o1', 'Shared', doc(p('draft')));
    await cycles(1, a, b);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    cut();
    await expect(a.engine.cycle()).rejects.toThrow('connection lost');
    expect(await keptBase(a.db)).toBe(JSON.stringify({ doc: doc(p('draft')), object_id: 'o1', updated_at: 't0' }));
    await b.db.execute("DELETE FROM objects WHERE id = 'o1'");

    await cycles(2, b, a);

    expect(await keptBase(a.db)).toBeNull();
    for (const d of [a, b]) expect(await objectRows(d.db, 'o1')).toEqual([]);
  });
});

/** The row a's doc tombstone keeps for o1, if any (R18). */
async function keptBase(db: SqlClient): Promise<string | null> {
  const [r] = await db.select<{ base: string | null }>("SELECT base FROM sync_rows WHERE tbl = 'object_docs' AND pk = ?", [
    encodePk(['o1']),
  ]);
  return r?.base ?? null;
}
