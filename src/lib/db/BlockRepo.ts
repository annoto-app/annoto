import type { SqlClient } from './SqlClient';
import type { Block, BlockType, BlockContent } from '../../types/domain';
import { newId, nowIso } from './ids';
import { positionBetween } from './position';
import { readContent, emptyDoc } from '../editor/content';

interface BlockRow {
  id: string;
  object_id: string;
  parent_block_id: string | null;
  position: number;
  type: string;
  content: string;
  created_at: string;
  updated_at: string;
}

const VALID_BLOCK_TYPES = new Set<string>([
  'paragraph', 'heading', 'bullet', 'numbered', 'todo', 'quote', 'code', 'divider', 'queryEmbed',
]);
function normalizeType(t: string): BlockType {
  if (t === 'text') return 'paragraph';
  return VALID_BLOCK_TYPES.has(t) ? (t as BlockType) : 'paragraph';
}

function mapRow(r: BlockRow): Block {
  let parsed: unknown;
  try {
    parsed = JSON.parse(r.content);
  } catch {
    parsed = null;
  }
  return {
    id: r.id,
    objectId: r.object_id,
    parentBlockId: r.parent_block_id,
    position: r.position,
    type: normalizeType(r.type),
    content: readContent(parsed),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export interface BlockRepo {
  findByObject(objectId: string): Promise<Block[]>;
  findById(id: string): Promise<Block | null>;
  create(input: {
    objectId: string;
    parentBlockId: string | null;
    afterBlockId: string | null;
    type?: BlockType;
    content?: BlockContent;
  }): Promise<Block>;
  update(
    id: string,
    patch: { content?: BlockContent; type?: BlockType; attrs?: BlockContent['attrs'] },
  ): Promise<Block>;
  reorder(id: string, afterBlockId: string | null): Promise<void>;
  move(id: string, parentBlockId: string | null, afterBlockId: string | null): Promise<void>;
  delete(id: string): Promise<void>;
}

export function createBlockRepo(db: SqlClient): BlockRepo {
  async function requireById(id: string): Promise<Block> {
    const rows = await db.select<BlockRow>('SELECT * FROM blocks WHERE id = ?', [id]);
    if (!rows.length) throw new Error(`Block not found: ${id}`);
    return mapRow(rows[0]);
  }

  async function siblings(objectId: string, parentBlockId: string | null): Promise<BlockRow[]> {
    if (parentBlockId === null) {
      return db.select<BlockRow>(
        'SELECT * FROM blocks WHERE object_id = ? AND parent_block_id IS NULL ORDER BY position',
        [objectId],
      );
    }
    return db.select<BlockRow>(
      'SELECT * FROM blocks WHERE object_id = ? AND parent_block_id = ? ORDER BY position',
      [objectId, parentBlockId],
    );
  }

  // Rewrite a sibling list to evenly-spaced integer positions 1..n (current
  // order preserved). Used to recover spacing after a midpoint collapse.
  async function renumberSiblings(sibs: BlockRow[]): Promise<void> {
    const ts = nowIso();
    for (let i = 0; i < sibs.length; i++) {
      await db.execute('UPDATE blocks SET position = ?, updated_at = ? WHERE id = ?', [
        i + 1,
        ts,
        sibs[i].id,
      ]);
    }
  }

  // Position for a block inserted/moved to sit after `afterBlockId` (null = front)
  // among `sibs` (which must NOT contain the block being placed). If the midpoint
  // between neighbours collapses under float precision (GH #34), renumber the
  // siblings to 1..n first — the neighbours are then consecutive integers, so a
  // fresh midpoint always fits.
  async function placeAfter(sibs: BlockRow[], afterBlockId: string | null): Promise<number> {
    const idx = afterBlockId === null ? -1 : sibs.findIndex((s) => s.id === afterBlockId);
    if (afterBlockId !== null && idx === -1) {
      throw new Error(`afterBlockId not found among siblings: ${afterBlockId}`);
    }
    const before = idx >= 0 ? sibs[idx].position : null;
    const after = idx + 1 < sibs.length ? sibs[idx + 1].position : null;
    const pos = positionBetween(before, after);
    if (pos !== null) return pos;
    // Collapse: only happens strictly between two neighbours. Renumber, then the
    // neighbours are (idx+1, idx+2) and the midpoint fits.
    await renumberSiblings(sibs);
    return positionBetween(idx + 1, idx + 2)!;
  }

  return {
    async findByObject(objectId) {
      const rows = await db.select<BlockRow>(
        'SELECT * FROM blocks WHERE object_id = ? ORDER BY position',
        [objectId],
      );
      return rows.map(mapRow);
    },
    async findById(id) {
      const rows = await db.select<BlockRow>('SELECT * FROM blocks WHERE id = ?', [id]);
      return rows.length ? mapRow(rows[0]) : null;
    },
    async create({ objectId, parentBlockId, afterBlockId, type = 'paragraph', content }) {
      const sibs = await siblings(objectId, parentBlockId);
      const position = await placeAfter(sibs, afterBlockId);
      const ts = nowIso();
      const id = newId();
      const value: BlockContent = content ?? { doc: emptyDoc() };
      await db.execute(
        `INSERT INTO blocks
           (id, object_id, parent_block_id, position, type, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, objectId, parentBlockId, position, type, JSON.stringify(value), ts, ts],
      );
      return requireById(id);
    },
    async update(id, patch) {
      const current = await requireById(id);
      const nextType = patch.type ?? current.type;
      const nextContent: BlockContent = patch.content
        ? patch.content
        : patch.attrs
          ? { ...current.content, attrs: { ...current.content.attrs, ...patch.attrs } }
          : current.content;
      if (patch.content || patch.type || patch.attrs) {
        await db.execute('UPDATE blocks SET type = ?, content = ?, updated_at = ? WHERE id = ?', [
          nextType,
          JSON.stringify(nextContent),
          nowIso(),
          id,
        ]);
      }
      return requireById(id);
    },
    async reorder(id, afterBlockId) {
      const block = await requireById(id);
      const sibs = (await siblings(block.objectId, block.parentBlockId)).filter((s) => s.id !== id);
      const position = await placeAfter(sibs, afterBlockId);
      await db.execute('UPDATE blocks SET position = ?, updated_at = ? WHERE id = ?', [
        position,
        nowIso(),
        id,
      ]);
    },
    async move(id, parentBlockId, afterBlockId) {
      const block = await requireById(id);
      const sibs = (await siblings(block.objectId, parentBlockId)).filter((s) => s.id !== id);
      const position = await placeAfter(sibs, afterBlockId);
      await db.execute(
        'UPDATE blocks SET parent_block_id = ?, position = ?, updated_at = ? WHERE id = ?',
        [parentBlockId, position, nowIso(), id],
      );
    },
    async delete(id) {
      await db.execute('DELETE FROM blocks WHERE id = ?', [id]);
    },
  };
}
