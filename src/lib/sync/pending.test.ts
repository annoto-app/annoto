// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { rowHash, type Row } from './canonical';
import { countPending } from './pending';
import { encodePk } from './tables';

async function db() {
  const d = createTestClient();
  await runMigrations(d);
  await d.execute('DELETE FROM sync_dirty');
  return d;
}

const tag = async (d: Awaited<ReturnType<typeof db>>, id: string) => (await d.select<Row>('SELECT * FROM tags WHERE id = ?', [id]))[0];

/** Records the tag as agreed with the vault at its current state, the way a pull or push leaves it. */
async function agree(d: Awaited<ReturnType<typeof db>>, id: string, ahead: number | null = null) {
  await d.execute('INSERT INTO sync_rows(tbl, pk, rev, hash, base, ahead) VALUES (?, ?, 1, ?, NULL, ?)', [
    'tags', encodePk([id]), await rowHash(await tag(d, id)), ahead,
  ]);
}

describe('countPending', () => {
  it('counts the changes the vault does not have, not the marks a pull left on rows it agreed', async () => {
    const d = await db();
    expect(await countPending(d)).toBe(0);

    // Pulled: the triggers mark it, but it is what the vault holds; the next push drops the mark unsent.
    await d.execute("INSERT INTO tags(id, name, created_at) VALUES ('pulled', 'Home', 't0')");
    await agree(d, 'pulled');
    expect(await countPending(d)).toBe(0);

    // Edited here after it was agreed.
    await d.execute("INSERT INTO tags(id, name, created_at) VALUES ('edited', 'Work', 't0')");
    await agree(d, 'edited');
    await d.execute("UPDATE tags SET name = 'Office' WHERE id = 'edited'");
    expect(await countPending(d)).toBe(1);

    // Never agreed: new here.
    await d.execute("INSERT INTO tags(id, name, created_at) VALUES ('fresh', 'Ideas', 't0')");
    expect(await countPending(d)).toBe(2);

    // A newer server version refused for a kept local change (R13) still waits.
    await d.execute("INSERT INTO tags(id, name, created_at) VALUES ('kept', 'Later', 't0')");
    await agree(d, 'kept', 7);
    expect(await countPending(d)).toBe(3);
  });
});
