// Schema versions (spec §8). Synced tables change additively only: a new column always has a default, and columns
// are never renamed, retyped or dropped, so devices on different app versions keep syncing. Every payload carries
// SYNC_EPOCH; a device refuses entries from a higher epoch (sync stops: "Update Annoto on this device").
import type { SqlClient } from '../db/SqlClient';
import { SYNCED_TABLES } from './tables';

/** Epoch 2 fences off Annoto 0.2.0–0.2.2. They open a note holding content they don't know (a table) as empty, and
 *  an edit there would sync the emptied note to every device. They refuse epoch 2 entries, so once a device runs a
 *  newer version, they stop syncing and ask to be updated instead. */
export const SYNC_EPOCH = 2;
/** The oldest epoch whose entries still apply here: epoch 2 changed nothing in what an entry holds. An entry from
 *  before it is held. */
export const OLDEST_EPOCH = 1;

/** Columns of every synced table at the start of epoch 1 (sorted), unchanged in epoch 2, or, for a table that started
 *  to sync later, the columns it started with. Additive changes need no edit here. */
export const EPOCH_BASELINE: Readonly<Record<string, readonly string[]>> = {
  object_types: ['color', 'created_at', 'icon', 'id', 'is_builtin', 'name', 'properties', 'template', 'updated_at'],
  objects: ['created_at', 'id', 'inbox', 'properties', 'title', 'type_id', 'updated_at'],
  object_docs: ['doc', 'object_id', 'updated_at'],
  tags: ['color', 'created_at', 'id', 'name'],
  object_tags: ['object_id', 'tag_id'],
  collection_defs: ['color', 'created_at', 'filter', 'icon', 'id', 'name', 'owner_type_id', 'source', 'views'],
  habit_checkins: ['created_at', 'day', 'habit_id'],
  attachments: ['created_at', 'data', 'id', 'mime', 'name', 'size'],
  feed_items: [
    'closed_at', 'converted_ref', 'data', 'due', 'external_id', 'id', 'kind', 'last_activity_at', 'occurred_at', 'rank',
    'source', 'status', 'title', 'updated_at', 'urgency', 'url', 'where_label', 'who',
  ],
  feed_sync: ['client_name', 'last_synced_at', 'source'],
  calendar_notes: ['event_key', 'object_id'],
  attendee_memory: ['is_person', 'key', 'person_id'],
  meeting_left_out: ['key', 'note_id'],
  sync_conflicts: ['created_at', 'device', 'id', 'kind', 'payload', 'pk', 'tbl'],
  // Synced since epoch 2: a device that does not know the table holds its entries (incoming.ts), so adding it changed
  // nothing an older device reads.
  trash: ['deleted_at', 'object_id', 'snapshot', 'title', 'type_id'],
  feed_mutes: ['created_at', 'id', 'scope', 'source', 'title', 'who'],
};

interface ColumnInfo { name: string; notnull: number; dflt_value: unknown; pk: number }

/** What makes this database's synced tables more than an additive change over the epoch baseline; [] when fine:
 *  a missing table, a baseline column gone (dropped or renamed), or a newer column an older device's insert would
 *  break (NOT NULL with no default). */
export async function checkSchemaAdditive(db: SqlClient): Promise<string[]> {
  const problems: string[] = [];
  for (const t of SYNCED_TABLES) {
    const cols = await db.select<ColumnInfo>('SELECT name, "notnull", dflt_value, pk FROM pragma_table_info(?)', [t.name]);
    if (!cols.length) {
      problems.push(`${t.name}: synced table missing`);
      continue;
    }
    const baseline = EPOCH_BASELINE[t.name] ?? [];
    const names = new Set(cols.map((c) => c.name));
    for (const name of baseline) if (!names.has(name)) problems.push(`${t.name}.${name}: baseline column missing`);
    for (const c of cols) {
      if (!baseline.includes(c.name) && c.notnull && c.dflt_value === null && !c.pk) {
        problems.push(`${t.name}.${c.name}: NOT NULL with no default`);
      }
    }
  }
  return problems;
}
