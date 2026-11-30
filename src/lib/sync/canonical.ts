export type Row = Record<string, unknown>;

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** JSON with keys sorted at every depth; unicode is emitted as-is. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** rowHash(null): the hash of a missing row. */
export const DELETED_HASH = 'deleted';

/** Hex SHA-256 of the canonical row; a missing row hashes to DELETED_HASH. */
export async function rowHash(row: Row | null): Promise<string> {
  if (row === null) return DELETED_HASH;
  const bytes = new TextEncoder().encode(canonicalJson(row));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
