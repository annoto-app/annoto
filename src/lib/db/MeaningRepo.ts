// The index of search by meaning (docs/search-by-meaning.md): each note's vectors, made on this device by a small model.
// It stays here: sync never carries it (lib/sync/tables.ts lists what it carries), and a note that goes, to the Trash
// too, takes its vectors with it. Rust reads the vectors (src-tauri/src/listen/meaning.rs); this keeps the rows.
import type { SqlClient } from './SqlClient';

/** Raise it when the model, how notes are cut (lib/meaning/pieces.ts) or the vectors change: every note is done again. */
export const MEANING_VERSION = 2;

// A new table, and older versions leave it alone: the data format stays (dataFormat.ts).
// `stamp` says what the vectors were made from. It and the gist come first, so reading them passes over no pieces.
export const MEANING_TABLES = [
  `CREATE TABLE IF NOT EXISTS meaning_index (
    object_id TEXT PRIMARY KEY REFERENCES objects(id) ON DELETE CASCADE,
    stamp TEXT NOT NULL,
    gist BLOB NOT NULL,
    pieces BLOB NOT NULL
  )`,
];

export interface MeaningRow {
  objectId: string;
  /** From `waiting`: what the note was when its text was read. */
  stamp: string;
  /** Vectors as hex, a byte a number. */
  gist: string;
  pieces: string;
}

export interface MeaningRepo {
  /** Notes whose vectors are missing or older than the note: how many, and the `limit` last edited of them. */
  waiting(limit: number): Promise<{ total: number; notes: { objectId: string; stamp: string }[] }>;
  /** Keeps a note's vectors, unless the note went meanwhile. */
  save(row: MeaningRow): Promise<void>;
  /** The notes there are, and the bytes the vectors take. */
  size(): Promise<{ notes: number; bytes: number }>;
  clear(): Promise<void>;
}

const STAMP = `'${MEANING_VERSION}|' || o.updated_at || '|' || coalesce(d.updated_at, '')`;

export function createMeaningRepo(db: SqlClient): MeaningRepo {
  return {
    async waiting(limit) {
      // The edit times come from their own index (idx_object_docs_updated): in the table they lie behind the whole notes.
      const rows = await db.select<{ objectId: string; stamp: string; total: number }>(`WITH d AS MATERIALIZED (SELECT object_id, updated_at FROM object_docs)
       SELECT o.id AS objectId, ${STAMP} AS stamp, COUNT(*) OVER () AS total
       FROM objects o LEFT JOIN d ON d.object_id = o.id LEFT JOIN meaning_index m ON m.object_id = o.id
       WHERE m.stamp IS NOT ${STAMP}
       ORDER BY max(o.updated_at, coalesce(d.updated_at, '')) DESC LIMIT ?`, [limit]);
      return { total: rows[0]?.total ?? 0, notes: rows.map(({ objectId, stamp }) => ({ objectId, stamp })) };
    },
    async save({ objectId, stamp, gist, pieces }) {
      await db.execute(
        `INSERT OR REPLACE INTO meaning_index (object_id, stamp, gist, pieces)
         SELECT id, ?, unhex(?), unhex(?) FROM objects WHERE id = ?`,
        [stamp, gist, pieces, objectId],
      );
    },
    async size() {
      const [row] = await db.select<{ notes: number; bytes: number }>('SELECT (SELECT COUNT(*) FROM objects) AS notes, coalesce(SUM(length(gist) + length(pieces)), 0) AS bytes FROM meaning_index');
      return row;
    },
    async clear() {
      await db.execute('DELETE FROM meaning_index');
      // The freed pages leave the file (auto_vacuum is incremental, migrations.ts).
      await db.execute('PRAGMA incremental_vacuum');
    },
  };
}
