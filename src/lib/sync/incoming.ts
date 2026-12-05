// Decrypting and checking server entries, for pulls and for stale-push merges alike.
import type { Row } from './canonical';
import { DamagedRowError, fromB64, openRow, type RowPayload, type VaultKeys } from './crypto';
import type { PulledChange } from './protocol';
import { pickColumns, unknownKeys, type Columns, type RowKey } from './rows';
import { OLDEST_EPOCH, SYNC_EPOCH } from './schemaVersion';
import { SYNCED_TABLES, type SyncedTable } from './tables';
import { parseDoc } from '../editor/docShape';

/** An entry from a higher epoch (spec §8): this device runs an older Annoto than the one that wrote it. */
export class SchemaMismatchError extends Error {
  constructor() {
    super('Update Annoto on this device: the vault holds data from a newer version');
    this.name = 'SchemaMismatchError';
  }
}

/** A decrypted server entry from an epoch this device reads; `row` is null for a delete, and holds only the columns this device
 *  has. `unknown` holds the rest of the payload (a newer version's columns), which this device carries (spec §8).
 *  `cascadeOf` names the parent a cascaded delete came with (R18). */
export interface Incoming {
  rev: number;
  rowId: string;
  t: SyncedTable;
  pk: unknown[];
  row: Row | null;
  unknown: Row;
  cascadeOf: RowKey | null;
  /** The device that pushed it. */
  device: string;
}

/** An authentic entry this device cannot apply yet, so it waits on the retry list, never counted damaged (spec §8):
 *  one from an epoch older than OLDEST_EPOCH (`device` is told to update), or one naming a table this device does not know (it
 *  applies once an update brings the table). */
export interface Held { held: 'outdated' | 'unknown table'; rowId: string; device: string }

export const isHeld = (c: Incoming | Held): c is Held => 'held' in c;

const isRecord = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const isEpoch = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isUnknownTable = (v: unknown): boolean => typeof v === 'string' && !SYNCED_TABLES.some((t) => t.name === v);

function parsePk(text: unknown, t: SyncedTable): unknown[] | null {
  if (typeof text !== 'string') return null;
  try {
    const pk: unknown = JSON.parse(text);
    return Array.isArray(pk) && pk.length === t.pk.length ? pk : null;
  } catch {
    return null;
  }
}

/** The parent a cascaded delete names: null when there is none, undefined when it is malformed. */
function parseCascade(v: unknown): RowKey | null | undefined {
  if (v === undefined) return null;
  if (!isRecord(v)) return undefined;
  const t = SYNCED_TABLES.find((s) => s.name === v.tbl);
  const pk = t ? parsePk(v.pk, t) : null;
  return t && pk ? { t, pk } : undefined;
}

/** Decrypts one entry. The epoch decides first, as another epoch's payload may have any shape: a higher one throws
 *  SchemaMismatchError, one older than OLDEST_EPOCH is held. Then an entry naming a table this device does not know is held, and
 *  anything else that fails authentication or is not a well-formed row is damaged. `columns`: the local schema's,
 *  the only ones `row` keeps. */
export async function openEntry(
  keys: VaultKeys,
  c: PulledChange,
  ciphertext: string,
  columns: Columns,
): Promise<Incoming | Held> {
  let sealed: Uint8Array;
  try {
    sealed = fromB64(ciphertext);
  } catch {
    throw new DamagedRowError();
  }
  const p: Partial<RowPayload> | null = await openRow(keys, c.rowId, sealed);
  if (!isRecord(p) || !isEpoch(p.epoch)) throw new DamagedRowError();
  if (p.epoch > SYNC_EPOCH) throw new SchemaMismatchError();
  const waiting = (held: Held['held']): Held => ({ held, rowId: c.rowId, device: c.device });
  if (p.epoch < OLDEST_EPOCH) return waiting('outdated');
  if (isUnknownTable(p.tbl) || (isRecord(p.cascadeOf) && isUnknownTable(p.cascadeOf.tbl))) return waiting('unknown table');
  const t = SYNCED_TABLES.find((s) => s.name === p.tbl);
  const pk = t ? parsePk(p.pk, t) : null;
  const row = p.op === 'upsert' && isRecord(p.row) ? p.row : p.op === 'delete' && (p.row === null || p.row === undefined) ? null : undefined;
  const pkMatches = !row || t?.pk.every((col, i) => row[col] === pk?.[i]);
  // A doc every device's walkers can read, or the row is damaged: a malformed doc would stop each device at boot.
  const docOk = !row || t?.name !== 'object_docs' || parseDoc(row.doc) !== null;
  const cascadeOf = parseCascade(p.cascadeOf);
  if (!t || !pk || row === undefined || !pkMatches || !docOk || cascadeOf === undefined) throw new DamagedRowError();
  const cols = columns.get(t) ?? [];
  return {
    rev: c.rev,
    rowId: c.rowId,
    t,
    pk,
    row: row && pickColumns(row, cols),
    unknown: row ? unknownKeys(row, cols) : {},
    cascadeOf: row ? null : cascadeOf,
    device: c.device,
  };
}

/** Decrypts a page. Damaged entries are listed and skipped; blobs pulled without ciphertext wait for a lazy fetch.
 *  An entry from a higher epoch throws, so nothing from the page applies. */
export async function openPage(
  keys: VaultKeys,
  changes: PulledChange[],
  damaged: string[],
  columns: Columns,
): Promise<(Incoming | Held)[]> {
  const opened: (Incoming | Held)[] = [];
  for (const c of changes) {
    if (c.ciphertext === null) continue;
    try {
      opened.push(await openEntry(keys, c, c.ciphertext, columns));
    } catch (e) {
      if (!(e instanceof DamagedRowError)) throw e;
      damaged.push(c.rowId);
    }
  }
  return opened;
}
