// @vitest-environment node
// Wall-clock checks, run alone by `npm run test:perf` (CI too): what the word index costs a start on 20,000 notes.
import { expect, it } from 'vitest';
import { createTestClient } from './testClient';
import { createRepos } from './index';
import { runMigrations } from './migrations';
import { catchUpSearch } from './searchCatchUp';
import type { SqlClient } from './SqlClient';
import { paragraphDoc } from '../editor/content';

const NOTES = 20_000;
const OLD = '2026-01-01T00:00:00.000Z';
const TEXT = 'The harbor plan needs a second quote before the budget meeting, and the lantern order waits for it. '.repeat(15);

it('a start on 20,000 notes checks the index at once, and builds a new one in short steps', async () => {
  const db = createTestClient();
  await runMigrations(db);
  const typeId = (await createRepos(db).objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ids = JSON.stringify(Array.from({ length: NOTES }, (_, i) => `n${i}`));
  await db.execute(
    `INSERT INTO objects (id, type_id, title, created_at, updated_at) SELECT value, ?, 'Note ' || key, '${OLD}', '${OLD}' FROM json_each(?)`,
    [typeId, ids],
  );
  await db.execute(`INSERT INTO object_docs (object_id, doc, updated_at) SELECT value, ?, '${OLD}' FROM json_each(?)`, [JSON.stringify(paragraphDoc(TEXT)), ids]);

  // How many statements it takes, each a round trip to the desktop's shell, and the longest one: a save waits for it.
  let statements = 0;
  let longest = 0;
  const timed = async <T,>(run: () => Promise<T>): Promise<T> => {
    const t0 = performance.now();
    const result = await run();
    statements += 1;
    longest = Math.max(longest, performance.now() - t0);
    return result;
  };
  const client: SqlClient = {
    execute: (sql, params) => timed(() => db.execute(sql, params)),
    select: <T,>(sql: string, params?: unknown[]) => timed(() => db.select<T>(sql, params)),
  };

  await catchUpSearch(client); // about 0.6 s here; 4 s in the app, behind the open window
  expect(await db.select('SELECT COUNT(*) AS n FROM search_index')).toEqual([{ n: NOTES }]);
  expect(statements).toBeLessThan(NOTES / 10); // it was one a note
  expect(longest).toBeLessThan(500); // about 15 ms here

  statements = 0;
  const started = performance.now();
  await catchUpSearch(client);
  expect(performance.now() - started).toBeLessThan(500); // about 20 ms here
  expect(statements).toBeLessThan(10);
}, 60_000);
