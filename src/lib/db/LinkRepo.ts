import { selectIn, type SqlClient } from './SqlClient';
import type { Backlink } from '../../types/domain';
import { newId, nowIso } from './ids';
import { createObjectDocRepo } from './ObjectDocRepo';
import { createObjectRepo } from './ObjectRepo';
import { backlinkMentions } from '../editor/doc';
import { extractLinkEdges, withLiveLabels } from '../editor/wikilink';
import { withWriteQueue } from './writeQueue';

export interface LinkRepo {
  syncForObject(sourceObjectId: string, targetIds: string[]): Promise<void>;
  findBacklinks(targetObjectId: string): Promise<Backlink[]>;
  /** Every source→target pair, once. */
  allEdges(): Promise<{ sourceObjectId: string; targetObjectId: string }[]>;
  /** One short text that changes when a doc is saved, added or removed, or a link is: what the Home's activity reads
   *  (docs' edit times and the links) is unchanged while it stays the same. */
  activityStamp(): Promise<string>;
  /** The objects that link to any of `targetIds`, once each: those whose text shows a target's title. */
  sourcesOf(targetIds: readonly string[]): Promise<string[]>;
}

export function createLinkRepo(db: SqlClient): LinkRepo {
  const docs = createObjectDocRepo(db);
  const objects = createObjectRepo(db);
  return {
    async activityStamp() {
      // Each edit time in whole milliseconds (ROUND: a cast truncates, and float error would fold two neighbouring
      // milliseconds into one), summed exactly and sent as text, which a JS number would round. A pulled doc keeps its
      // own, older edit time, so a newest-time check alone would miss it; the sum does not.
      const [row] = await db.select<{ stamp: string }>(`SELECT
        (SELECT COUNT(*) || ':' || IFNULL(SUM(CAST(ROUND((julianday(updated_at) - 2440587.5) * 86400000) AS INTEGER)), 0) FROM object_docs)
        || '/' || (SELECT COUNT(*) || ':' || IFNULL(SUM(rowid), 0) FROM links) AS stamp`);
      return row?.stamp ?? '';
    },
    async sourcesOf(targetIds) {
      const rows = await selectIn<{ source_object_id: string }>(
        db, 'SELECT DISTINCT source_object_id FROM links WHERE target_object_id IN (?)', [...new Set(targetIds)],
      );
      return [...new Set(rows.map((r) => r.source_object_id))];
    },
    async allEdges() {
      const rows = await db.select<{ source_object_id: string; target_object_id: string }>(
        'SELECT DISTINCT source_object_id, target_object_id FROM links',
      );
      return rows.map((r) => ({ sourceObjectId: r.source_object_id, targetObjectId: r.target_object_id }));
    },
    async syncForObject(sourceObjectId, targetIds) {
      // DELETE-then-INSERT serialized (NOT a transaction — raw BEGIN wedges the
      // pooled tauri backend, see writeQueue.ts). withWriteQueue keeps overlapping
      // calls (React StrictMode double-invoke / rapid saves) from interleaving;
      // INSERT OR IGNORE + the (source_object_id, target_object_id) UNIQUE index
      // remain as a backstop that also heals any pre-existing duplicates — see
      // migration. A crash mid-loop leaves a partial index that self-heals on the
      // next save of this object.
      await withWriteQueue(db, async () => {
        await db.execute('DELETE FROM links WHERE source_object_id = ?', [sourceObjectId]);
        const ts = nowIso();
        const seen = new Set<string>();
        for (const targetId of targetIds) {
          if (seen.has(targetId)) continue; // one row per (source, target)
          seen.add(targetId);
          // Skip targets that no longer exist: deleting an object cascades its link
          // rows away but leaves the dead [[wikilink]] in every citing doc, so the
          // next save (and boot's rebuildLinksFromDocs) would re-insert it and trip
          // the target FK. The EXISTS guard keeps that filtering in the DB.
          await db.execute(
            `INSERT OR IGNORE INTO links (id, source_object_id, target_object_id, created_at)
             SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM objects WHERE id = ?)`,
            [newId(), sourceObjectId, targetId, ts, targetId],
          );
        }
      });
    },
    async findBacklinks(targetObjectId) {
      const rows = await db.select<{ source_object_id: string; title: string }>(
        `SELECT l.source_object_id, o.title AS title
         FROM links l JOIN objects o ON o.id = l.source_object_id
         WHERE l.target_object_id = ? ORDER BY o.title`,
        [targetObjectId],
      );
      const out: Backlink[] = [];
      for (const r of rows) {
        const stored = await docs.get(r.source_object_id);
        // Snippets show every link in the block by its target's title now, not the label it was saved with.
        const titles = stored ? await objects.titles(extractLinkEdges(stored)) : new Map<string, string>();
        const doc = stored ? withLiveLabels(stored, (id) => titles.get(id)) : null;
        const mentions = doc ? backlinkMentions(doc, targetObjectId) : [];
        out.push({
          sourceObjectId: r.source_object_id,
          sourceObjectTitle: r.title,
          snippet: mentions[0]?.text ?? '',
          snippets: mentions.map((m) => m.text),
          sections: mentions.map((m) => m.section),
        });
      }
      return out;
    },
  };
}
