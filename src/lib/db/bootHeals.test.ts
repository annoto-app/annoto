// @vitest-environment node
// M7: the heals that read every note run once per heal version, not at every start (minutes in a browser).
import { describe, expect, it } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';
import type { SqlClient } from './SqlClient';

function counting(db: SqlClient): { db: SqlClient; docReads: () => number } {
  let reads = 0;
  return {
    db: {
      ...db,
      execute: (sql, params) => db.execute(sql, params),
      select: (sql, params) => {
        if (/FROM object_docs/i.test(sql)) reads += 1;
        return db.select(sql, params);
      },
    },
    docReads: () => reads,
  };
}

describe('boot heals', () => {
  it('a start after the first reads no note for the per-object heals', async () => {
    const raw = createTestClient();
    await runMigrations(raw);
    const repos = createRepos(raw);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    for (let i = 0; i < 5; i++) await repos.objects.create({ typeId: pageTypeId, title: `Note ${i}` });

    const c = counting(raw);
    await runMigrations(c.db);
    expect(c.docReads()).toBe(0);
  });
});
