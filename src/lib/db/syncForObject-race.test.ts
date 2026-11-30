import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';

// Regression: overlapping (concurrent) syncForObject calls — e.g. React
// StrictMode double-invocation or two rapid saves — must NOT produce duplicate
// link/relation rows. DELETE+INSERT is not atomic, so a UNIQUE index + INSERT
// OR IGNORE keeps the derived index idempotent under interleaving.
describe('syncForObject is duplicate-safe under concurrency', () => {
  async function setup() {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const oem = await repos.objects.create({ typeId: pageTypeId, title: 'OEM' });
    const src = await repos.objects.create({ typeId: pageTypeId, title: 'Source' });
    return { repos, oem, src };
  }

  it('concurrent link syncs leave a single backlink', async () => {
    const { repos, oem, src } = await setup();
    await Promise.all([
      repos.links.syncForObject(src.id, [oem.id]),
      repos.links.syncForObject(src.id, [oem.id]),
    ]);
    expect(await repos.links.findBacklinks(oem.id)).toHaveLength(1);
  });

  it('concurrent relation syncs leave a single incoming relation', async () => {
    const { repos, oem, src } = await setup();
    const edges = [{ sourcePropertyId: 'p1', targetId: oem.id }];
    await Promise.all([
      repos.relations.syncForObject({ sourceObjectId: src.id, edges }),
      repos.relations.syncForObject({ sourceObjectId: src.id, edges }),
    ]);
    expect(await repos.relations.findIncoming(oem.id)).toHaveLength(1);
  });

  it('re-running migrations heals pre-existing duplicate relation rows', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const oem = await repos.objects.create({ typeId: pageTypeId, title: 'OEM' });
    const src = await repos.objects.create({ typeId: pageTypeId, title: 'Source' });

    // Simulate a DB that accumulated duplicate rows under the old (un-guarded)
    // code: drop the UNIQUE guard, then inject two identical relation rows.
    await db.execute('DROP INDEX IF EXISTS idx_relations_source_prop_target');
    for (const id of ['r1', 'r2']) {
      await db.execute(
        `INSERT INTO relations (id, source_object_id, source_property_id, target_object_id, created_at)
         VALUES (?, ?, 'p1', ?, '2026-01-01')`,
        [id, src.id, oem.id],
      );
    }
    expect(await repos.relations.findIncoming(oem.id)).toHaveLength(2);

    // Boot again → dedupeRelations collapses the duplicates and restores the guard.
    await runMigrations(db);
    expect(await repos.relations.findIncoming(oem.id)).toHaveLength(1);
  });
});
