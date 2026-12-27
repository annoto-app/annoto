import type { FeedSync } from './types';

/** The account a refresh command from before accounts became (src-tauri/src/ai_accounts.rs): its sources keep plain names. */
export const MAIN = 'main';

/** Where an account's rows from `source` are kept: two accounts can both read a mailbox, and neither may clear the other's. */
export const sourceFor = (source: string, account: string | null): string => (account === null || account === MAIN ? source : `${source}@${account}`);

/** The source without the account: `gmail@a1b2c3d4` is `gmail`. */
export const baseSource = (source: string): string => source.split('@')[0];

/** Two readings this far apart are not of the same day: the older one is no longer kept up. */
const APART_MS = 24 * 60 * 60 * 1000;

/**
 * Sources that repeat another: the same mailbox or workspace, by its own name, read by two accounts. The Home lists each
 * once. An account's own rows come before plain ones (an earlier version's, on another computer), and the choice stays
 * the same from one reading to the next, so what the person closed does not come back from the other copy.
 * ponytail: it goes by the name the AI gives the place, and two AIs may name one workspace differently; compare the rows'
 * ids if that lists things twice for people.
 */
export function doubles(syncs: readonly Pick<FeedSync, 'source' | 'account' | 'lastSyncedAt'>[]): ReadonlySet<string> {
  const places = new Map<string, typeof syncs>();
  for (const s of syncs) {
    if (!s.account) continue;
    const place = `${baseSource(s.source)} ${s.account.trim().toLowerCase()}`;
    places.set(place, [...(places.get(place) ?? []), s]);
  }
  return new Set([...places.values()].flatMap((same) => {
    const newest = Math.max(...same.map((s) => Date.parse(s.lastSyncedAt)));
    const kept = same.filter((s) => newest - Date.parse(s.lastSyncedAt) < APART_MS)
      .sort((a, b) => Number(b.source.includes('@')) - Number(a.source.includes('@')) || a.source.localeCompare(b.source))[0];
    return same.filter((s) => s !== kept).map((s) => s.source);
  }));
}

/** The account that fills the source. Plain names are the first account's, or a client's the person connected by hand. */
export const accountOf = (source: string): string => source.split('@')[1] ?? MAIN;
