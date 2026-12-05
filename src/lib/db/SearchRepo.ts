import type { SqlClient } from './SqlClient';

export interface SearchHit { objectId: string; title: string; snippet: string }

export interface SearchRepo {
  indexObject(input: { objectId: string; title: string; body: string }): Promise<void>;
  removeObject(objectId: string): Promise<void>;
  search(query: string, limit?: number): Promise<SearchHit[]>;
  /** Objects (other than `excludeId`) whose text holds every word of `phrase` in a row, any case: candidates
   *  for a mention, to be checked against their doc. */
  mentioning(phrase: string, excludeId: string, limit: number): Promise<string[]>;
  /** Objects holding any of `words` (prefixes), best first, title matches weighted up; with their whole text.
   *  For Ask your notes, which reads the best passages of each. */
  searchAny(words: string[], limit: number): Promise<{ objectId: string; title: string; body: string }[]>;
  reindexAll(rows: { objectId: string; title: string; body: string }[]): Promise<void>;
  count(): Promise<number>;
}

const tokens = (query: string): string[] => query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Safe FTS5 prefix MATCH: drop operators, suffix each token with '*'.
function toMatch(query: string): string {
  return tokens(query).map((t) => `${t}*`).join(' ');
}

interface Row { object_id: string; title: string; body: string }

export function createSearchRepo(db: SqlClient): SearchRepo {
  return {
    async indexObject({ objectId, title, body }) {
      await db.execute('DELETE FROM search_index WHERE object_id = ?', [objectId]);
      await db.execute('INSERT INTO search_index (object_id, title, body) VALUES (?, ?, ?)', [objectId, title, body]);
    },
    async removeObject(objectId) {
      await db.execute('DELETE FROM search_index WHERE object_id = ?', [objectId]);
    },
    async search(query, limit = 20) {
      const q = query.trim();
      if (!q) return [];
      const match = toMatch(q);
      if (!match) return [];
      try {
        // snippet column 2 = body (0=object_id UNINDEXED, 1=title, 2=body)
        const rows = await db.select<{ object_id: string; title: string; snippet: string }>(
          `SELECT object_id, title, snippet(search_index, 2, '', '', '…', 12) AS snippet
           FROM search_index WHERE search_index MATCH ? ORDER BY bm25(search_index) LIMIT ?`,
          [match, limit],
        );
        return rows.map((r) => ({ objectId: r.object_id, title: r.title, snippet: r.snippet }));
      } catch {
        const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
        const rows = await db.select<Row>(
          `SELECT object_id, title, body FROM search_index WHERE title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\' LIMIT ?`,
          [like, like, limit],
        );
        return rows.map((r) => ({ objectId: r.object_id, title: r.title, snippet: (r.body ?? '').slice(0, 120) }));
      }
    },
    async mentioning(phrase, excludeId, limit) {
      const words = tokens(phrase);
      if (!words.length) return [];
      try {
        // A phrase in the body column (tokens only: no quote or operator gets through).
        const rows = await db.select<{ object_id: string }>(
          'SELECT object_id FROM search_index WHERE search_index MATCH ? AND object_id != ? LIMIT ?',
          [`body : "${words.join(' ')}"`, excludeId, limit],
        );
        return rows.map((r) => r.object_id);
      } catch {
        const like = `%${phrase.trim().replace(/[%_\\]/g, '\\$&')}%`;
        const rows = await db.select<{ object_id: string }>(
          `SELECT object_id FROM search_index WHERE body LIKE ? ESCAPE '\\' AND object_id != ? LIMIT ?`,
          [like, excludeId, limit],
        );
        return rows.map((r) => r.object_id);
      }
    },
    async searchAny(words, limit) {
      const terms = [...new Set(words.flatMap(tokens))];
      if (!terms.length) return [];
      try {
        // Column weights: object_id (unindexed), title ×4, body ×1.
        const rows = await db.select<Row>(
          `SELECT object_id, title, body FROM search_index WHERE search_index MATCH ? ORDER BY bm25(search_index, 0.0, 4.0, 1.0) LIMIT ?`,
          [terms.map((t) => `${t}*`).join(' OR '), limit],
        );
        return rows.map((r) => ({ objectId: r.object_id, title: r.title, body: r.body ?? '' }));
      } catch {
        // No FTS5: the plain table, any word in the title or the text, in no order. Tokens hold no % or _.
        const likes = terms.map((t) => `%${t}%`);
        const where = likes.map(() => 'title LIKE ? OR body LIKE ?').join(' OR ');
        const rows = await db.select<Row>(`SELECT object_id, title, body FROM search_index WHERE ${where} LIMIT ?`, [...likes.flatMap((l) => [l, l]), limit]);
        return rows.map((r) => ({ objectId: r.object_id, title: r.title, body: r.body ?? '' }));
      }
    },
    // NOTE: not transactional — a throw mid-rebuild leaves the index partial; callers should treat a reindexAll error as "index empty, retry".
    async reindexAll(rows) {
      await db.execute('DELETE FROM search_index', []);
      for (const r of rows) {
        await db.execute('INSERT INTO search_index (object_id, title, body) VALUES (?, ?, ?)', [r.objectId, r.title, r.body]);
      }
    },
    async count() {
      const rows = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM search_index', []);
      return rows[0]?.c ?? 0;
    },
  };
}
