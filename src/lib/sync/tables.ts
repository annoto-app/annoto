export type TableKind = 'row' | 'set' | 'blob';

export interface SyncedTable {
  name: string;
  pk: string[];
  kind: TableKind;
  /** Column used as tie-break, if any. */
  updatedAt: string | null;
  /** Columns holding JSON that is merged per key. */
  jsonColumns: string[];
  /** Cascade parent: deleting the parent row removes this row. */
  parent: { table: string; column: string } | null;
}

function table(
  name: string,
  pk: string[],
  kind: TableKind,
  opts: Partial<Pick<SyncedTable, 'updatedAt' | 'jsonColumns' | 'parent'>> = {},
): SyncedTable {
  return { name, pk, kind, updatedAt: null, jsonColumns: [], parent: null, ...opts };
}

const OBJECT_PARENT = { table: 'objects', column: 'object_id' };

/** Every table that syncs, in dependency order. */
export const SYNCED_TABLES: readonly SyncedTable[] = [
  table('object_types', ['id'], 'row', { updatedAt: 'updated_at' }),
  table('objects', ['id'], 'row', { updatedAt: 'updated_at', jsonColumns: ['properties'] }),
  table('object_docs', ['object_id'], 'row', { updatedAt: 'updated_at', parent: OBJECT_PARENT }),
  table('tags', ['id'], 'row'),
  table('object_tags', ['object_id', 'tag_id'], 'set', { parent: OBJECT_PARENT }),
  table('collection_defs', ['id'], 'row'),
  table('habit_checkins', ['day', 'habit_id'], 'set'),
  table('attachments', ['id'], 'blob'),
  table('feed_items', ['id'], 'row', { updatedAt: 'updated_at' }),
  table('feed_sync', ['source'], 'row'),
  table('calendar_notes', ['event_key'], 'row'),
  table('attendee_memory', ['key', 'person_id'], 'set'),
  table('meeting_left_out', ['note_id', 'key'], 'set'),
  table('sync_conflicts', ['id'], 'set'),
  // The Trash (lib/db/TrashRepo.ts): an entry holds the whole object, so every device can restore it. Two devices'
  // entries for one object merge by mergeTrash.ts. An older device holds these entries until it is updated (spec §8).
  table('trash', ['object_id'], 'row'),
  // Not relevant on the Home (lib/feed/mutes.ts): added and deleted, never edited. An older device holds these entries.
  table('feed_mutes', ['id'], 'set'),
];

export function syncedTable(name: string): SyncedTable {
  const found = SYNCED_TABLES.find((t) => t.name === name);
  if (!found) throw new Error(`Not a synced table: ${name}`);
  return found;
}

/** Same text SQLite's json_array(...) produces for these values. */
export function encodePk(values: unknown[]): string {
  return JSON.stringify(values);
}
