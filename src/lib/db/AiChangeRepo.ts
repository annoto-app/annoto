// What AI clients changed in the person's notes (docs/ai.md#changes-by-your-ai): who wrote, when, and the note before
// and after, so the change can be taken back later around what was typed since. Kept on this device, like the version
// history: sync never carries this table (lib/sync/tables.ts lists what it carries).
import type { SqlClient } from './SqlClient';
import type { ProseMirrorJSON } from '../../types/domain';

/** create: a new page; replace, append: its text; details: only its title or properties; add_todo, edit_todo: one to-do. */
export type AiAction = 'create' | 'replace' | 'append' | 'details' | 'add_todo' | 'edit_todo';

/** A note as it stood at one moment. */
export interface NoteState {
  title: string;
  properties: Record<string, unknown>;
  doc: ProseMirrorJSON | null;
}

export interface AiChange {
  id: number;
  at: string;
  /** The AI client's own name; null when it gave none. */
  client: string | null;
  action: AiAction;
  objectId: string;
  /** The note's title after the change. */
  title: string;
  /** The to-do's words, for the to-do actions. */
  detail: string | null;
  undoneAt: string | null;
}

export interface AiChangeStates {
  /** null: the note was not there before. */
  before: NoteState | null;
  after: NoteState;
}

/** The newest changes kept, and for how long. ponytail: whole docs as text, so a hundred changes to very long notes take
 *  some megabytes; compress them (VersionRepo's pack) if that shows, and teach MEDIA_TEXTS to read them. */
export const AI_CHANGES_KEPT = 100;
export const AI_CHANGES_DAYS = 30;

export const AI_CHANGE_TABLES = [
  `CREATE TABLE IF NOT EXISTS ai_changes (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    client TEXT,
    action TEXT NOT NULL,
    object_id TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT,
    before TEXT,
    after TEXT NOT NULL,
    undone_at TEXT
  )`,
];

export interface AiChangeRepo {
  add(change: Omit<AiChange, 'id' | 'at' | 'undoneAt'> & AiChangeStates): Promise<AiChange>;
  /** Newest first. */
  list(): Promise<AiChange[]>;
  /** One change with the note before and after it; null when it is no longer kept. */
  get(id: number): Promise<(AiChange & AiChangeStates) | null>;
  markUndone(id: number): Promise<void>;
  /** Forgets the changes to these notes (they were deleted for good). */
  removeFor(objectIds: readonly string[]): Promise<void>;
}

interface Row {
  id: number;
  at: string;
  client: string | null;
  action: string;
  object_id: string;
  title: string;
  detail: string | null;
  undone_at: string | null;
}

const COLUMNS = 'id, at, client, action, object_id, title, detail, undone_at';
const DAY_MS = 24 * 60 * 60_000;

const toChange = (r: Row): AiChange => ({
  id: r.id, at: r.at, client: r.client, action: r.action as AiAction, objectId: r.object_id, title: r.title, detail: r.detail, undoneAt: r.undone_at,
});

export function createAiChangeRepo(db: SqlClient, clock: () => Date = () => new Date()): AiChangeRepo {
  return {
    async add({ client, action, objectId, title, detail, before, after }) {
      const at = clock().toISOString();
      await db.execute(
        'INSERT INTO ai_changes (at, client, action, object_id, title, detail, before, after) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [at, client, action, objectId, title, detail, before && JSON.stringify(before), JSON.stringify(after)],
      );
      const [row] = await db.select<Row>(`SELECT ${COLUMNS} FROM ai_changes ORDER BY id DESC LIMIT 1`);
      await pruneAiChanges(db, clock());
      return toChange(row);
    },
    async list() {
      return (await db.select<Row>(`SELECT ${COLUMNS} FROM ai_changes ORDER BY id DESC`)).map(toChange);
    },
    async get(id) {
      const [row] = await db.select<Row & { before: string | null; after: string }>(`SELECT ${COLUMNS}, before, after FROM ai_changes WHERE id = ?`, [id]);
      return row ? { ...toChange(row), before: row.before && JSON.parse(row.before), after: JSON.parse(row.after) } : null;
    },
    async markUndone(id) {
      await db.execute('UPDATE ai_changes SET undone_at = ? WHERE id = ?', [clock().toISOString(), id]);
    },
    async removeFor(objectIds) {
      if (objectIds.length === 0) return;
      // One JSON parameter: any number of ids, whatever SQLite's limit on bound ones.
      await db.execute('DELETE FROM ai_changes WHERE object_id IN (SELECT value FROM json_each(?))', [JSON.stringify(objectIds)]);
    },
  };
}

/** Drops what is too old or past the newest AI_CHANGES_KEPT, and the changes to notes deleted for good. */
export async function pruneAiChanges(db: SqlClient, now = new Date()): Promise<void> {
  await db.execute(
    `DELETE FROM ai_changes WHERE at < ?
       OR id NOT IN (SELECT id FROM ai_changes ORDER BY id DESC LIMIT ${AI_CHANGES_KEPT})
       OR object_id NOT IN (SELECT id FROM objects UNION ALL SELECT object_id FROM trash)`,
    [new Date(now.getTime() - AI_CHANGES_DAYS * DAY_MS).toISOString()],
  );
}
