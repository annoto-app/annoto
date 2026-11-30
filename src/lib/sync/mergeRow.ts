import { canonicalJson, type Row } from './canonical';
import type { SyncedTable } from './tables';

export interface FieldConflict {
  column: string;
  key?: string;
  lost: unknown;
}
export interface RowMerge {
  row: Row;
  conflicts: FieldConflict[];
}

type Side = 'local' | 'remote';

const same = (a: unknown, b: unknown): boolean =>
  a === b || (a !== undefined && b !== undefined && canonicalJson(a) === canonicalJson(b));

function parseObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Newer updated_at wins; ties and tables without updated_at go to remote. */
function winner(table: SyncedTable, local: Row, remote: Row): Side {
  const col = table.updatedAt;
  if (!col) return 'remote';
  return String(local[col] ?? '') > String(remote[col] ?? '') ? 'local' : 'remote';
}

/** Three-way pick for one value: undefined means both changed (a conflict). */
function pick(base: unknown, hasBase: boolean, l: unknown, r: unknown): Side | 'same' | null {
  if (same(l, r)) return 'same';
  if (hasBase && same(l, base)) return 'remote';
  if (hasBase && same(r, base)) return 'local';
  return null;
}

function mergeJsonColumn(
  column: string,
  base: unknown,
  l: Record<string, unknown>,
  r: Record<string, unknown>,
  win: Side,
  conflicts: FieldConflict[],
): string {
  const b = parseObject(base) ?? {};
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) {
    const lv = l[key];
    const rv = r[key];
    const choice = pick(b[key], true, lv, rv);
    let value: unknown;
    if (choice === 'same' || choice === 'local') value = lv;
    else if (choice === 'remote') value = rv;
    else {
      value = win === 'local' ? lv : rv;
      conflicts.push({ column, key, lost: win === 'local' ? rv : lv });
    }
    if (value !== undefined) out[key] = value;
  }
  return canonicalJson(out);
}

/** Canonical form of a JSON-object column so key order and whitespace do not matter. */
function normalizeJson(value: unknown): unknown {
  const parsed = parseObject(value);
  return parsed ? canonicalJson(parsed) : value;
}

function mergeColumn(
  table: SyncedTable,
  column: string,
  base: Row | null,
  local: Row,
  remote: Row,
  win: Side,
  conflicts: FieldConflict[],
): unknown {
  const isJson = table.jsonColumns.includes(column);
  const prep = isJson ? normalizeJson : (v: unknown) => v;
  const l = prep(local[column]);
  const r = prep(remote[column]);
  const choice = pick(prep(base?.[column]), !!base && column in base, l, r);
  if (choice === 'same' || choice === 'local') return l;
  if (choice === 'remote') return r;
  if (isJson) {
    const lo = parseObject(l);
    const ro = parseObject(r);
    if (lo && ro) return mergeJsonColumn(column, base?.[column], lo, ro, win, conflicts);
  }
  conflicts.push({ column, lost: win === 'local' ? r : l });
  return win === 'local' ? l : r;
}

export function mergeRow(table: SyncedTable, base: Row | null, local: Row, remote: Row): RowMerge {
  const conflicts: FieldConflict[] = [];
  const win = winner(table, local, remote);
  const row: Row = {};
  const stamp = table.updatedAt;
  for (const column of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    // A column one side lacks (another app version, spec §8) is unchanged by that side: the other side's stands.
    if (!Object.hasOwn(local, column)) row[column] = remote[column];
    else if (!Object.hasOwn(remote, column)) row[column] = local[column];
    else if (column === stamp) {
      const a = String(local[column] ?? '');
      const b = String(remote[column] ?? '');
      row[column] = a > b ? local[column] : remote[column];
    } else {
      row[column] = mergeColumn(table, column, base, local, remote, win, conflicts);
    }
  }
  return { row, conflicts };
}
