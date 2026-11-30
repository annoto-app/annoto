// Lazy attachments (web): a pull with blobs: false leaves attachment bodies on the server. This fetches one when
// the editor opens it, validates it as a pulled entry, and applies it through the pull's own applier, so the row
// is recorded as in sync and never echoes back.
import type { SqlClient } from '../db/SqlClient';
import { createAttachmentRepo, type Attachment } from '../db/AttachmentRepo';
import { createApplier } from './apply';
import { rowId, type VaultKeys } from './crypto';
import { isHeld, openEntry } from './incoming';
import * as rows from './rows';
import { encodePk } from './tables';
import type { SyncTransport } from './transport';

const TABLE = 'attachments';

export function createAttachmentFetcher(deps: {
  db: SqlClient;
  transport: SyncTransport;
  keys: VaultKeys;
}): (id: string) => Promise<Attachment | null> {
  const { db, transport, keys } = deps;
  const repo = createAttachmentRepo(db);

  /** Never throws: a network error, a missing, damaged or held entry, or one from a newer epoch is null, and a
   *  later call tries again. */
  return async (id) => {
    try {
      const entry = await transport.row(await rowId(keys, TABLE, encodePk([id])));
      if (!entry || entry.ciphertext === null) return null;
      const columns = await rows.localColumns(db);
      const opened = await openEntry(keys, entry, entry.ciphertext, columns);
      if (isHeld(opened) || opened.t.name !== TABLE || !opened.row || opened.pk[0] !== id) return null;
      const edges = (await rows.foreignKeys(db)).filter((e) => e.cascade);
      const applier = createApplier(db, { applied: 0, unapplied: [] }, edges, columns);
      if ((await applier.apply(opened)) === 'constraint') return null;
      return await repo.get(id);
    } catch {
      return null;
    }
  };
}
