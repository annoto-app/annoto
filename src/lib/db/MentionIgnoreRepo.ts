import type { SqlClient } from './SqlClient';

/** An unlinked mention set aside: one line of a note (`snippet`, its words), or the whole note (`snippet` ''). */
export interface MentionIgnore {
  sourceId: string;
  snippet: string;
}

/** What Ignore keeps out of an object's Unlinked mentions (mention_ignores). On this device only: it does not sync.
 *  ponytail: rows of a deleted object stay; a few bytes each, swept with the next heal if they ever add up. */
export interface MentionIgnoreRepo {
  forTarget(targetId: string): Promise<MentionIgnore[]>;
  add(targetId: string, ignore: MentionIgnore): Promise<void>;
  remove(targetId: string, ignore: MentionIgnore): Promise<void>;
}

export function createMentionIgnoreRepo(db: SqlClient): MentionIgnoreRepo {
  return {
    async forTarget(targetId) {
      const rows = await db.select<{ source_id: string; snippet: string }>(
        'SELECT source_id, snippet FROM mention_ignores WHERE target_id = ?',
        [targetId],
      );
      return rows.map((r) => ({ sourceId: r.source_id, snippet: r.snippet }));
    },
    async add(targetId, { sourceId, snippet }) {
      await db.execute('INSERT OR IGNORE INTO mention_ignores (target_id, source_id, snippet) VALUES (?, ?, ?)', [targetId, sourceId, snippet]);
    },
    async remove(targetId, { sourceId, snippet }) {
      await db.execute('DELETE FROM mention_ignores WHERE target_id = ? AND source_id = ? AND snippet = ?', [targetId, sourceId, snippet]);
    },
  };
}
