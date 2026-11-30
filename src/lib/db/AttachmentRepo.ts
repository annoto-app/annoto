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
}

export function createAttachmentRepo(db: SqlClient): AttachmentRepo {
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
  };
}
