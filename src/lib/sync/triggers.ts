import type { SqlClient } from '../db/SqlClient';
import { SYNCED_TABLES, type SyncedTable } from './tables';

type Row = 'NEW' | 'OLD';

function markDirty(t: SyncedTable, ...rows: Row[]): string {
  return rows
    .map((r) => {
      const pk = `json_array(${t.pk.map((c) => `${r}.${c}`).join(', ')})`;
      // Not "INSERT OR IGNORE": an outer upsert's DO UPDATE overrides that and aborts on a duplicate.
      return `INSERT INTO sync_dirty(tbl, pk) VALUES ('${t.name}', ${pk}) ON CONFLICT DO NOTHING;`;
    })
    .join(' ');
}

const TRIGGERS = [
  { suffix: 'ai', event: 'INSERT', rows: ['NEW'] },
  { suffix: 'au', event: 'UPDATE', rows: ['NEW', 'OLD'] },
  { suffix: 'ad', event: 'DELETE', rows: ['OLD'] },
] as const satisfies readonly { suffix: string; event: string; rows: readonly Row[] }[];

/** (Re)creates the change-capture triggers on every synced table. Safe to call repeatedly. */
export async function installSyncTriggers(db: SqlClient): Promise<void> {
  for (const t of SYNCED_TABLES) {
    for (const { suffix, event, rows } of TRIGGERS) {
      const name = `sync_${t.name}_${suffix}`;
      await db.execute(`DROP TRIGGER IF EXISTS ${name}`);
      // IF NOT EXISTS: the desktop driver is a pool, and the next connection may still cache the dropped trigger.
      // Plain CREATE fails on that cache; IF NOT EXISTS checks the live schema, re-reads it and creates the trigger.
      await db.execute(`CREATE TRIGGER IF NOT EXISTS ${name} AFTER ${event} ON ${t.name} BEGIN ${markDirty(t, ...rows)} END`);
    }
  }
}

/** Hex SHA-256 over the synced tables' column names. Sync no longer compares it: devices on different schemas sync
 *  by epoch (schemaVersion.ts). Ordered by name, not position: a column added by ALTER TABLE on an older database
 *  sits last there, wherever a fresh one has it. */
export async function schemaFingerprint(db: SqlClient): Promise<string> {
  let text = '';
  for (const t of SYNCED_TABLES) {
    const cols = await db.select<{ name: string }>(`SELECT name FROM pragma_table_info('${t.name}') ORDER BY name`);
    text += `${t.name}:${cols.map((c) => c.name).join(',')};`;
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
