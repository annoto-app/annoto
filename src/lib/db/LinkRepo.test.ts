import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';
import { createObjectDocRepo } from './ObjectDocRepo';
import { createLinkRepo } from './LinkRepo';
import { wikilinkNodeJSON } from '../editor/wikilink';
import type { ProseMirrorJSON } from '../../types/domain';

function docLinking(targetId: string): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'see ' }, wikilinkNodeJSON(targetId, 'Target')] },
    ],
  };
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const pageTypeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
  const objects = createObjectRepo(db);
  const docs = createObjectDocRepo(db);
  const src = await objects.create({ typeId: pageTypeId, title: 'Source' });
  const tgt = await objects.create({ typeId: pageTypeId, title: 'Target' });
  await docs.save(src.id, docLinking(tgt.id));
  return { db, links: createLinkRepo(db), src, tgt };
}

describe('LinkRepo', () => {
  it('syncForObject issues no raw transaction statements (BEGIN via the pooled tauri-plugin-sql backend strands an open txn and wedges every write)', async () => {
    const { db, src, tgt } = await setup();
    const sent: string[] = [];
    const recording = {
      execute: (sql: string, params?: unknown[]) => {
        sent.push(sql);
        return db.execute(sql, params);
      },
      select: <T>(sql: string, params?: unknown[]) => db.select<T>(sql, params),
    };
    await createLinkRepo(recording).syncForObject(src.id, [tgt.id]);
    expect(sent.filter((s) => /^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(s))).toEqual([]);
  });

  it('findBacklinks returns every citing phrase (snippets), not just the first', async () => {
    const { db, links, src, tgt } = await setup();
    const docs = createObjectDocRepo(db);
    await docs.save(src.id, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'met ' }, wikilinkNodeJSON(tgt.id, 'Target')] },
        { type: 'paragraph', content: [{ type: 'text', text: 'unrelated' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'call ' }, wikilinkNodeJSON(tgt.id, 'Target'), { type: 'text', text: ' back' }] },
      ],
    });
    await links.syncForObject(src.id, [tgt.id]);
    const back = await links.findBacklinks(tgt.id);
    expect(back).toHaveLength(1); // still one row per citing object
    expect(back[0].snippets).toEqual(['met Target', 'call Target back']);
    expect(back[0].snippet).toBe('met Target'); // first phrase kept for legacy consumers
  });

  it('syncForObject inserts a row per target; findBacklinks derives a doc snippet', async () => {
    const { links, src, tgt } = await setup();
    await links.syncForObject(src.id, [tgt.id]);
    const back = await links.findBacklinks(tgt.id);
    expect(back).toHaveLength(1);
    expect(back[0].sourceObjectId).toBe(src.id);
    expect(back[0].sourceObjectTitle).toBe('Source');
    expect(back[0].snippet.length).toBeGreaterThan(0);
    expect(back[0]).not.toHaveProperty('sourceBlockId');
  });

  it('syncForObject is idempotent (replaces prior rows)', async () => {
    const { links, src, tgt } = await setup();
    await links.syncForObject(src.id, [tgt.id]);
    await links.syncForObject(src.id, [tgt.id]);
    expect(await links.findBacklinks(tgt.id)).toHaveLength(1);
  });

  it('syncForObject with no targets clears prior rows', async () => {
    const { links, src, tgt } = await setup();
    await links.syncForObject(src.id, [tgt.id]);
    await links.syncForObject(src.id, []);
    expect(await links.findBacklinks(tgt.id)).toHaveLength(0);
  });

  it('deleting the target object cascades inbound links away', async () => {
    const { db, links, src, tgt } = await setup();
    await links.syncForObject(src.id, [tgt.id]);
    await db.execute('DELETE FROM objects WHERE id = ?', [tgt.id]);
    const rows = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM links', []);
    expect(rows[0].c).toBe(0);
  });
});

describe('LinkRepo dangling targets', () => {
  it('syncForObject tolerates a target object that no longer exists (deleting a page leaves dead wikilinks in every citing doc)', async () => {
    const { db, links, src, tgt } = await setup();
    await db.execute('DELETE FROM objects WHERE id = ?', [tgt.id]);
    await links.syncForObject(src.id, [tgt.id]);
    expect(await links.findBacklinks(tgt.id)).toEqual([]);
  });

  it('allEdges returns each source→target pair once', async () => {
    const { links, src, tgt } = await setup();
    await links.syncForObject(src.id, [tgt.id, tgt.id]);
    expect(await links.allEdges()).toEqual([{ sourceObjectId: src.id, targetObjectId: tgt.id }]);
  });
});

