// The "N changes waiting" count of Settings › Sync. The triggers mark every write, a pull's own included, and the
// next push drops a mark whose row still hashes to the agreed version without sending it. Counting sync_dirty alone
// would show a pull's rows as waiting until then.
import type { SqlClient } from '../db/SqlClient';
import { rowHash } from './canonical';
import * as rows from './rows';
import { SYNCED_TABLES } from './tables';

/** Dirty rows the vault does not have, by the push's own rule (rows.isLocalChange). A row never agreed on counts
 *  without being read: only a row made and removed before its first push would be counted wrongly, until that push. */
export async function countPending(db: SqlClient): Promise<number> {
  const [{ n: unagreed }] = await db.select<{ n: number }>(
    'SELECT count(*) AS n FROM sync_dirty d WHERE NOT EXISTS (SELECT 1 FROM sync_rows r WHERE r.tbl = d.tbl AND r.pk = d.pk)',
  );
  const agreed = await db.select<{ tbl: string; pk: string } & rows.SyncState>(
    'SELECT d.tbl, d.pk, r.rev, r.hash, r.base, r.ahead FROM sync_dirty d JOIN sync_rows r ON r.tbl = d.tbl AND r.pk = d.pk',
  );
  let changed = 0;
  for (const a of agreed) {
    const t = SYNCED_TABLES.find((s) => s.name === a.tbl);
    if (!t) continue;
    const pk = JSON.parse(a.pk) as unknown[]; // R9: bound as values, never spliced
    if (rows.isLocalChange(a, await rowHash(await rows.readRow(db, t, pk)))) changed += 1;
  }
  return unagreed + changed;
}
