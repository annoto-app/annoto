import type { SqlClient } from './SqlClient';
import type { IncomingRelation } from '../../types/domain';
import type { RelationEdge } from '../types/objectRelations';
import { newId, nowIso } from './ids';
import { withWriteQueue } from './writeQueue';

interface IncomingRow {
  source_object_id: string;
  source_property_id: string;
  title: string;
}

export interface RelationRepo {
  syncForObject(input: { sourceObjectId: string; edges: RelationEdge[] }): Promise<void>;
  findIncoming(targetObjectId: string): Promise<IncomingRelation[]>;
}

export function createRelationRepo(db: SqlClient): RelationRepo {
  return {
    async syncForObject({ sourceObjectId, edges }) {
      // DELETE-then-INSERT serialized (NOT a transaction — raw BEGIN wedges the
      // pooled tauri backend, see writeQueue.ts). withWriteQueue keeps overlapping
      // calls (React StrictMode double-invoke / rapid edits) from interleaving;
      // INSERT OR IGNORE + the UNIQUE index on
      // (source_object_id, source_property_id, target_object_id) remain as a
      // backstop that also heals pre-existing duplicates — see migration. A crash
      // mid-loop leaves a partial index that self-heals on the next save.
      await withWriteQueue(db, async () => {
        await db.execute('DELETE FROM relations WHERE source_object_id = ?', [sourceObjectId]);
        const ts = nowIso();
        for (const edge of edges) {
          await db.execute(
            `INSERT OR IGNORE INTO relations (id, source_object_id, source_property_id, target_object_id, created_at)
             VALUES (?, ?, ?, ?, ?)`,
            [newId(), sourceObjectId, edge.sourcePropertyId, edge.targetId, ts],
          );
        }
      });
    },
    async findIncoming(targetObjectId) {
      const rows = await db.select<IncomingRow>(
        `SELECT r.source_object_id, r.source_property_id, o.title AS title
         FROM relations r
         JOIN objects o ON o.id = r.source_object_id
         WHERE r.target_object_id = ?
         ORDER BY o.title`,
        [targetObjectId],
      );
      return rows.map((r) => ({
        sourceObjectId: r.source_object_id,
        sourceObjectTitle: r.title,
        sourcePropertyId: r.source_property_id,
      }));
    },
  };
}
