import type { AiAccount } from '../ai/client';
import { accountOf } from '../feed/source';
import { LOCAL_SOURCE } from '../feed/types';
import type { PersonRow } from './waiting';

type Roles = readonly Pick<AiAccount, 'id' | 'role'>[];

/** Offered to everyone, and first on the Home. Any other role is the person's own words. */
const SUGGESTED = ['Work', 'Personal'];
/** Over the rows of an account without a role, and the promises found in the person's own notes. */
const OTHER = 'Other';

/** The roles to choose from, in the order the Home lists them. */
export const roleNames = (accounts: Roles): string[] => [...new Set([...SUGGESTED, ...accounts.flatMap((a) => a.role ?? [])])];

/** The role of the account that brings a source's rows. The person's own notes have none: `accountOf` would give them the first account's. */
export const roleOf = (source: string, accounts: Roles): string | null =>
  (source === LOCAL_SOURCE ? null : accounts.find((a) => a.id === accountOf(source))?.role ?? null);

/**
 * The people under what their accounts are for, each group in the order given. Someone who writes to two accounts keeps
 * one row, under the role of their first ask that has one. One list while the accounts' roles tell nothing apart.
 */
export function byRole(rows: PersonRow[], accounts: Roles): { label: string; rows: PersonRow[] }[] {
  if (new Set(accounts.map((a) => a.role)).size < 2) return [{ label: OTHER, rows }];
  const label = (row: PersonRow) => row.asks.map((a) => roleOf(a.source, accounts)).find((r) => r !== null) ?? OTHER;
  return [...new Set([...roleNames(accounts).filter((r) => r !== OTHER), OTHER])]
    .map((role) => ({ label: role, rows: rows.filter((r) => label(r) === role) }))
    .filter((g) => g.rows.length > 0);
}
