// A copy of the desktop database, taken before sync is set up on it (create empties the bookkeeping, join empties
// every synced table). It sits beside annoto.db, so the person finds it where their notes live.
import type { SqlClient } from '../db/SqlClient';

/** sync_meta key: where the copy taken before sync went (Settings › Sync shows it). */
export const BACKUP_KEY = 'backup_path';

export class BackupError extends Error {
  name = 'BackupError';
  constructor(cause: unknown) {
    super("Could not save a copy of this computer's notes first, so nothing changed.", { cause });
  }
}

/** Copies the whole database, consistent, beside its file (VACUUM INTO). The copy's path; null for a database with no
 *  file (in memory). Throws BackupError when the copy fails. */
export async function backupDatabase(db: SqlClient, now = new Date()): Promise<string | null> {
  const [main] = await db.select<{ file: string }>("SELECT file FROM pragma_database_list WHERE name = 'main'");
  if (!main?.file) return null;
  const stamp = now.toISOString().slice(0, 19).replace(/:/g, '-');
  const path = `${main.file.replace(/\.db$/, '')}-before-sync-${stamp}.db`;
  try {
    await db.execute('VACUUM INTO ?', [path]);
  } catch (e) {
    throw new BackupError(e);
  }
  return path;
}
