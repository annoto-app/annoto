import type { SqlClient } from './SqlClient';
import { setMeta } from '../sync/rows';
import { withWriteQueue } from './writeQueue';

export interface SearchHit { objectId: string; title: string; snippet: string }

export interface SearchRepo {
  indexObject(input: { objectId: string; title: string; body: string }): Promise<void>;
  removeObject(objectId: string): Promise<void>;
  search(query: string, limit?: number): Promise<SearchHit[]>;
  /** The start of each object's text, for a gallery's previews: one query, however many are asked. */
  heads(ids: readonly string[]): Promise<Map<string, string>>;
  /** Objects (other than `excludeId`) whose text holds every word of `phrase` in a row, any case: candidates
   *  for a mention, to be checked against their doc. */
  mentioning(phrase: string, excludeId: string, limit: number): Promise<string[]>;
  /** Objects holding any of `words` (prefixes), best first, title matches weighted up; with their whole text.
   *  For Ask your notes, which reads the best passages of each. */
  searchAny(words: string[], limit: number): Promise<{ objectId: string; title: string; body: string }[]>;
  /** Other objects most like this one by its distinctive words (BM25 over the index), best first,
   *  leaving out those it links to or from (a link or a relation). Related notes under a note. */
  related(objectId: string, limit: number): Promise<SearchHit[]>;
  /** Of `ids`, those `objectId` neither links to nor is linked from (a link or a relation), in their order. */
  unlinked(objectId: string, ids: readonly string[]): Promise<string[]>;
}

/** sync_meta: how far the index is checked against the notes (searchCatchUp.ts), or that it is damaged. */
export const SEARCH_INDEX_KEY = 'search_index';
export const SEARCH_INDEX_DAMAGED = 'damaged';

/** SQLite's words for a table it cannot read ("fts5: corruption found reading blob…", "database disk image is
 *  malformed"): the text is all every driver passes on. */
export const isDamage = (e: unknown): boolean => /corrupt|malformed/i.test(String(e));

const tokens = (query: string): string[] => query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Safe FTS5 prefix MATCH: drop operators, suffix each token with '*'.
function toMatch(query: string): string {
  return tokens(query).map((t) => `${t}*`).join(' ');
}

/** Not the object itself, and no link or relation between the two. */
const NOT_LINKED = (column: string) => `${column} != ?
             AND ${column} NOT IN (SELECT target_object_id FROM links WHERE source_object_id = ?)
             AND ${column} NOT IN (SELECT source_object_id FROM links WHERE target_object_id = ?)
             AND ${column} NOT IN (SELECT target_object_id FROM relations WHERE source_object_id = ?)
             AND ${column} NOT IN (SELECT source_object_id FROM relations WHERE target_object_id = ?)`;

interface Row { object_id: string; title: string; body: string }

/** Enough of a note to fill a card. */
const HEAD_CHARS = 320;

/** The most frequent words of a note whose rarity is looked up: enough to find its distinctive ones. */
const CANDIDATE_TERMS = 40;
/** The distinctive words a related note is searched by. */
const KEY_TERMS = 12;
/** A related note scores at least this share of the best one: a lone shared word doesn't make the list.
 *  ponytail: a fixed share, tuned on a small vault; a per-vault threshold if lists read thin or noisy. */
const MIN_SHARE_OF_BEST = 0.25;

/** A note's words by count, most frequent first: three letters or more, with a letter in them (no years, no "12"). */
function termCounts(text: string): [string, number][] {
  const counts = new Map<string, number>();
  for (const t of tokens(text)) if (t.length >= 3 && /\p{L}/u.test(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/**
 * The words that set a note apart: count × rarity, the IDF BM25 uses, so a word in half the notes or
 * more weighs nothing. A word in no other note (`df` 1, the note itself) finds nothing and is dropped.
 */
export function keyTerms(counts: [string, number][], df: number[], total: number, k = KEY_TERMS): string[] {
  return counts
    .map(([term, tf], i) => ({ term, score: df[i] > 1 ? tf * Math.log((total - df[i] + 0.5) / (df[i] + 0.5)) : 0 }))
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((t) => t.term);
}

export function createSearchRepo(db: SqlClient): SearchRepo {
  /** A damaged index is made anew at the next start; until then the plain queries below answer. */
  const noteDamage = async (e: unknown): Promise<void> => {
    if (isDamage(e)) await setMeta(db, SEARCH_INDEX_KEY, SEARCH_INDEX_DAMAGED).catch(() => {});
  };
  return {
    // Queued: the catch-up at start (searchCatchUp.ts) writes the same rows.
    indexObject: ({ objectId, title, body }) => withWriteQueue(db, async () => {
      await db.execute('DELETE FROM search_index WHERE object_id = ?', [objectId]);
      await db.execute('INSERT INTO search_index (object_id, title, body) VALUES (?, ?, ?)', [objectId, title, body]);
    }).catch(async (e: unknown) => { await noteDamage(e); throw e; }),
    async removeObject(objectId) {
      await db.execute('DELETE FROM search_index WHERE object_id = ?', [objectId]);
    },
    async heads(ids) {
      if (!ids.length) return new Map();
      const rows = await db.select<{ object_id: string; head: string }>(
        `SELECT object_id, substr(body, 1, ${HEAD_CHARS}) AS head FROM search_index WHERE object_id IN (${ids.map(() => '?').join(', ')})`,
        [...ids],
      );
      return new Map(rows.map((r) => [r.object_id, r.head ?? '']));
    },
    async search(query, limit = 20) {
      const q = query.trim();
      if (!q) return [];
      const match = toMatch(q);
      if (!match) return [];
      const literal = q.replace(/[%_\\]/g, '\\$&');
      try {
        // Notes named by the words come before notes that only mention them: "kit" is Kitchen renovation, not the
        // person whose note links to it, and one whose name starts that way leads them.
        // snippet column 2 = body (0=object_id UNINDEXED, 1=title, 2=body).
        const rows = await db.select<{ object_id: string; title: string; snippet: string }>(
          `SELECT object_id, title, snippet(search_index, 2, '', '', '…', 12) AS snippet
           FROM search_index WHERE search_index MATCH ?
           ORDER BY title LIKE ? ESCAPE '\\' DESC,
             object_id IN (SELECT object_id FROM search_index WHERE search_index MATCH ?) DESC,
             bm25(search_index, 0.0, 4.0, 1.0)
           LIMIT ?`,
          [match, `${literal}%`, `title : (${match})`, limit],
        );
        return rows.map((r) => ({ objectId: r.object_id, title: r.title, snippet: r.snippet }));
      } catch (e) {
        await noteDamage(e);
        const like = `%${literal}%`;
        const rows = await db.select<Row>(
          `SELECT object_id, title, body FROM search_index WHERE title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\'
           ORDER BY title LIKE ? ESCAPE '\\' DESC LIMIT ?`,
          [like, like, like, limit],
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
      } catch (e) {
        await noteDamage(e);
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
      } catch (e) {
        await noteDamage(e);
        // No FTS5: the plain table, any word in the title or the text, in no order. Tokens hold no % or _.
        const likes = terms.map((t) => `%${t}%`);
        const where = likes.map(() => 'title LIKE ? OR body LIKE ?').join(' OR ');
        const rows = await db.select<Row>(`SELECT object_id, title, body FROM search_index WHERE ${where} LIMIT ?`, [...likes.flatMap((l) => [l, l]), limit]);
        return rows.map((r) => ({ objectId: r.object_id, title: r.title, body: r.body ?? '' }));
      }
    },
    async related(objectId, limit) {
      try {
        const [own] = await db.select<Row>('SELECT object_id, title, body FROM search_index WHERE object_id = ?', [objectId]);
        if (!own) return [];
        const counts = termCounts(`${own.title} ${own.body ?? ''}`).slice(0, CANDIDATE_TERMS);
        if (!counts.length) return [];
        // How many notes hold each word, and how many there are: one round trip. Tokens hold no quote.
        const phrase = counts.map(([t]) => `"${t}"`);
        const [row] = await db.select<Record<string, number>>(
          `SELECT (SELECT COUNT(*) FROM search_index) AS n, ${phrase.map((_, i) => `(SELECT COUNT(*) FROM search_index WHERE search_index MATCH ?) AS d${i}`).join(', ')}`,
          phrase,
        );
        const terms = keyTerms(counts, counts.map((_, i) => row?.[`d${i}`] ?? 0), row?.n ?? 0);
        if (!terms.length) return [];
        // Column weights: object_id (unindexed), title ×2, body ×1.
        // bm25 is negative, lower is better.
        const rows = await db.select<{ object_id: string; title: string; snippet: string; score: number }>(
          `SELECT object_id, title, snippet(search_index, 2, '', '', '…', 12) AS snippet, bm25(search_index, 0.0, 2.0, 1.0) AS score FROM search_index
           WHERE search_index MATCH ? AND ${NOT_LINKED('object_id')}
           ORDER BY score LIMIT ?`,
          [terms.map((t) => `"${t}"`).join(' OR '), objectId, objectId, objectId, objectId, objectId, limit],
        );
        const floor = (rows[0]?.score ?? 0) * MIN_SHARE_OF_BEST;
        return rows.filter((r) => r.score <= floor).map((r) => ({ objectId: r.object_id, title: r.title, snippet: r.snippet }));
      } catch (e) {
        await noteDamage(e);
        // ponytail: no FTS5 (the plain-table fallback), no related notes; nothing to rank them by.
        return [];
      }
    },
    async unlinked(objectId, ids) {
      if (!ids.length) return [];
      // One JSON parameter holds any number of ids; json_each's key keeps their order.
      const rows = await db.select<{ id: string }>(
        `SELECT value AS id FROM json_each(?) WHERE ${NOT_LINKED('value')} ORDER BY key`,
        [JSON.stringify(ids), objectId, objectId, objectId, objectId, objectId],
      );
      return rows.map((r) => r.id);
    },
  };
}
