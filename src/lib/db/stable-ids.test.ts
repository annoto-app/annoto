// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { todayIso } from '../date/day';

async function workspace() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjectTypes();
  const dailyTypeId = ws.getState().dailyNoteTypeId!;
  const dailies = async (dateIso: string) =>
    (await repos.objects.findAll()).filter((o) => o.typeId === dailyTypeId && o.title === dateIso);
  return { db, repos, ws, pageTypeId, dailyTypeId, dailies };
}

describe('stable identities', () => {
  it('a new daily note gets a stable id', async () => {
    const { ws, dailyTypeId } = await workspace();
    await ws.getState().ensureDaily('2026-11-07');
    const daily = ws.getState().objects.find((o) => o.typeId === dailyTypeId && o.title === '2026-11-07');
    expect(daily?.id).toBe('daily-2026-11-07');
  });

  it('a daily converted to another type leaves its day free for a new daily, under a new id', async () => {
    const { ws, pageTypeId, dailies } = await workspace();
    await ws.getState().ensureDaily('2026-11-07');
    await ws.getState().convertObject('daily-2026-11-07', pageTypeId, {});
    expect(ws.getState().error).toBeNull();

    await ws.getState().ensureDaily('2026-11-07');

    expect(ws.getState().error).toBeNull();
    const [daily] = await dailies('2026-11-07');
    expect(daily.id).not.toBe('daily-2026-11-07');
    expect(ws.getState().objects.map((o) => o.id)).toContain(daily.id);
  });

  it("capturing to today works after today's daily was converted", async () => {
    const { ws, pageTypeId, dailies } = await workspace();
    const today = todayIso();
    await ws.getState().ensureDaily(today);
    await ws.getState().convertObject(`daily-${today}`, pageTypeId, {});

    await ws.getState().captureToToday('a thought');
    await ws.getState().captureBlock('today', '', { type: 'paragraph', content: [{ type: 'text', text: 'a block' }] });

    expect(ws.getState().error).toBeNull();
    expect(await dailies(today)).toHaveLength(1);
  });

  it('a daily in the database but not yet in the store is returned, not made twice', async () => {
    const { repos, ws, dailyTypeId, dailies } = await workspace();
    await ws.getState().loadObjects();
    // Pulled by sync after the store loaded: the database has it, the store does not.
    await repos.objects.create({ id: 'daily-2026-11-07', typeId: dailyTypeId, title: '2026-11-07' });
    expect(ws.getState().objects.map((o) => o.id)).not.toContain('daily-2026-11-07');

    await ws.getState().ensureDaily('2026-11-07');

    expect(ws.getState().error).toBeNull();
    expect((await dailies('2026-11-07')).map((o) => o.id)).toEqual(['daily-2026-11-07']);
    expect(ws.getState().objects.map((o) => o.id)).toContain('daily-2026-11-07');
  });

  it('builtin types get fixed ids on a fresh database', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const ids = (await db.select<{ id: string }>('SELECT id FROM object_types')).map((r) => r.id);
    expect(ids).toContain('builtin-type-page');
    expect(ids).toContain('builtin-type-daily-note');
  });

  it('an existing builtin keeps its id', async () => {
    const db = createTestClient();
    await runMigrations(db, { schemaOnly: true });
    await db.execute(
      `INSERT INTO object_types (id, name, icon, color, is_builtin, created_at, updated_at)
       VALUES ('legacy-page', 'Page', 'file-text', 'slate', 1, 't', 't')`,
    );
    await runMigrations(db);
    const rows = await db.select<{ id: string }>("SELECT id FROM object_types WHERE name = 'Page' AND is_builtin = 1");
    expect(rows.map((r) => r.id)).toEqual(['legacy-page']);
  });

  it('schemaOnly creates tables and writes no rows, only the synced column snapshot (P2-R9)', async () => {
    const db = createTestClient();
    await runMigrations(db, { schemaOnly: true });
    const tables = (await db.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
    expect(tables).toContain('sync_dirty');
    expect(tables).toContain('objects');
    for (const t of ['object_types', 'collection_defs', 'sync_dirty']) {
      const [{ c }] = await db.select<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`);
      expect(c, t).toBe(0);
    }
    expect(await db.select('SELECT key FROM sync_meta')).toEqual([{ key: 'synced_columns' }]);
  });
});
