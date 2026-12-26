import type { SqlClient } from './SqlClient';
import { newId, nowIso } from './ids';

/** A file dropped into a note (image, audio memo). The bytes live in the DB as
 *  base64 so a note and its media travel together in one SQLite file. */
export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** base64, no `data:` prefix */
  data: string;
}

export interface AttachmentRepo {
  create(file: Omit<Attachment, 'id'>): Promise<string>;
  get(id: string): Promise<Attachment | null>;
  /** The attachments the note's doc uses. */
  usedBy(objectId: string): Promise<string[]>;
  /** The attachments `text` names (a doc, or several joined). */
  mentionedIn(text: string): Promise<string[]>;
  /** Of the attachments in `ids` (all of them when left out), those no note, template, set-aside version or object
   *  in the Trash uses. */
  findUnused(ids?: readonly string[]): Promise<string[]>;
  /** Deletes these attachments. Sync's triggers queue each delete, so the server drops its copy too. */
  remove(ids: readonly string[]): Promise<void>;
  /** remove(findUnused(ids)). */
  deleteUnused(ids?: readonly string[]): Promise<void>;
}

// Every text a reference can sit in: notes, type templates, set-aside versions, objects in the Trash (their snapshot
// holds their doc: they keep their recordings and images until they go for good), and notes as they were before an AI
// client changed them (an Undo brings their images back). A reference is an `attachmentId`
// attr, so texts without that word are left out. An id is a UUID: finding it in a text never mistakes one attachment
// for another. The search runs in JS: its includes() is far faster than SQLite's instr() over the same text.
const MEDIA_TEXTS = `SELECT doc AS text FROM object_docs WHERE instr(doc, 'attachmentId') > 0
  UNION ALL SELECT template FROM object_types WHERE instr(template, 'attachmentId') > 0
  UNION ALL SELECT payload FROM sync_conflicts WHERE instr(payload, 'attachmentId') > 0
  UNION ALL SELECT snapshot FROM trash WHERE instr(snapshot, 'attachmentId') > 0
  UNION ALL SELECT before FROM ai_changes WHERE undone_at IS NULL AND instr(before, 'attachmentId') > 0`;
/** Ids per DELETE, under SQLite's limit on bound parameters. */
const DELETE_CHUNK = 500;

export function createAttachmentRepo(db: SqlClient): AttachmentRepo {
  const allIds = async () => (await db.select<{ id: string }>('SELECT id FROM attachments')).map((r) => r.id);
  const mentionedIn = async (text: string): Promise<string[]> =>
    text.includes('attachmentId') ? (await allIds()).filter((id) => text.includes(id)) : [];
  const findUnused = async (ids?: readonly string[]): Promise<string[]> => {
    const candidates = ids ?? (await allIds());
    if (candidates.length === 0) return [];
    const media = (await db.select<{ text: string }>(MEDIA_TEXTS)).map((r) => r.text).join('\n');
    return candidates.filter((id) => !media.includes(id));
  };
  const remove = async (ids: readonly string[]): Promise<void> => {
    if (ids.length === 0) return;
    for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
      const chunk = ids.slice(i, i + DELETE_CHUNK);
      await db.execute(`DELETE FROM attachments WHERE id IN (${chunk.map(() => '?').join(', ')})`, chunk);
    }
    // The freed pages leave the file (auto_vacuum is incremental, migrations.ts): the audio is no longer in it.
    // ponytail: up to 4 KB of each attachment's start stays in a page still in use until a write reuses it; zeroing it
    // needs PRAGMA secure_delete on every pooled connection, which tauri-plugin-sql has no hook for.
    await db.execute('PRAGMA incremental_vacuum');
  };
  return {
    async create({ name, mime, size, data }) {
      const id = newId();
      await db.execute('INSERT INTO attachments (id, name, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, name, mime, size, data, nowIso()]);
      return id;
    },
    async get(id) {
      const rows = await db.select<Attachment>('SELECT id, name, mime, size, data FROM attachments WHERE id = ?', [id]);
      return rows[0] ?? null;
    },
    async usedBy(objectId) {
      const [row] = await db.select<{ doc: string }>('SELECT doc FROM object_docs WHERE object_id = ?', [objectId]);
      return mentionedIn(row?.doc ?? '');
    },
    mentionedIn,
    findUnused,
    remove,
    deleteUnused: async (ids) => remove(await findUnused(ids)),
  };
}
