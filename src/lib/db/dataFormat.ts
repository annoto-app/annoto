import type { SqlClient } from './SqlClient';

// An older Annoto opening a database a newer one wrote could damage it without a word: its migrations and saves know
// nothing of what changed. So each database carries the format of its data in SQLite's own `user_version`, and a
// version that finds a newer format refuses to open it (App.tsx shows "This data was saved by a newer Annoto").
// Annoto 0.2.2 and older never read it: nothing can change what they do.

/** The data format this version reads and writes. Raise it when a version stores data an older one would damage or
 *  misread (a table or column that changes meaning, a row an older version rewrites wrongly). A new table or a
 *  nullable column needs no bump: older versions leave them alone, and sync carries columns it does not know.
 *  0: a database no version stamped (Annoto 0.2.2 and older, or a new file). 1: the first stamped.
 *  2: an object in the Trash keeps its recordings and images in `attachments`, in use by its entry (TrashRepo.ts); a
 *  format-1 version's sweep would delete them. */
export const DATA_FORMAT = 2;

/** A newer Annoto wrote this database: this version must not write to it. */
export class NewerDataError extends Error {
  readonly format: number;
  constructor(format: number) {
    super(`This data was saved by a newer Annoto (data format ${format}; this version knows up to ${DATA_FORMAT}).`);
    this.name = 'NewerDataError';
    this.format = format;
  }
}

/** The database's data format; throws NewerDataError when it is newer than this version's. Only reads. */
export async function checkDataFormat(db: SqlClient): Promise<number> {
  const [row] = await db.select<{ user_version: number }>('PRAGMA user_version');
  const format = Number(row?.user_version ?? 0);
  if (format > DATA_FORMAT) throw new NewerDataError(format);
  return format;
}

/** Checks the format, then stamps this version's. Run before any other write, so a start that is cut short still
 *  leaves the stamp. The stamp only goes up. */
export async function stampDataFormat(db: SqlClient): Promise<void> {
  if ((await checkDataFormat(db)) < DATA_FORMAT) await db.execute(`PRAGMA user_version = ${DATA_FORMAT}`);
}
