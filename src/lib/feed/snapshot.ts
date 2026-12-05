import { newId } from '../db/ids';
import type { FeedItem, FeedItemInput } from './types';

/** A dismissed or converted item is kept this long after it closed, so a refresh that still lists it can't bring it
 *  back; once it is that old and the AI no longer lists it, it goes. */
export const CLOSED_KEEP_DAYS = 30;
const CLOSED_KEEP_MS = CLOSED_KEEP_DAYS * 24 * 60 * 60 * 1000;

/**
 * Merge an AI snapshot for one source into what is stored (spec §6.2):
 * - new external ids become open items; open ones are updated in place;
 * - open items the snapshot no longer lists are deleted (the ask was resolved);
 * - dismissed/converted items stay closed unless the AI reports activity after they
 *   were closed — then they reopen with the new content. Unknown activity time never
 *   reopens anything; times are compared as instants. A closed item still takes a new
 *   kind and kind-specific fields, so it stays hidden as what it now is.
 * - a snoozed open item stays snoozed with its new content, unless its thread has activity newer than the stored one;
 * - open items in `keep` (their new version was refused) are left alone;
 * - closed items the snapshot no longer lists are deleted once closed for CLOSED_KEEP_DAYS.
 */
export function planSnapshot(
  existing: FeedItem[],
  incoming: FeedItemInput[],
  source: string,
  now: string,
  makeId: () => string = newId,
  keep: ReadonlySet<string> = new Set(),
): { upsert: FeedItem[]; deleteIds: string[] } {
  const latest = new Map(incoming.map((i) => [i.externalId, i]));
  const mine = existing.filter((e) => e.source === source);
  const byExternal = new Map(mine.map((e) => [e.externalId, e]));
  const upsert: FeedItem[] = [];
  // Activity known and after `than`; unknown activity never counts as new.
  const later = (activity: string | null, than: string | null) => activity !== null && than !== null && Date.parse(activity) > Date.parse(than);

  for (const item of latest.values()) {
    const prev = byExternal.get(item.externalId);
    const row = { ...item, lastActivityAt: item.lastActivityAt ?? item.occurredAt, source, status: 'open' as const, convertedRef: null, closedAt: null, snoozedUntil: null, updatedAt: now };
    const newerActivity = later(item.lastActivityAt, prev?.closedAt ?? null);
    if (!prev) upsert.push({ ...row, id: makeId() });
    // A run that sent the item without its link keeps the one it had (the reply link); a new message wakes a snoozed one.
    else if (prev.status === 'open' || newerActivity) {
      const snoozedUntil = later(item.lastActivityAt, prev.lastActivityAt) ? null : prev.snoozedUntil;
      upsert.push({ ...row, url: row.url ?? prev.url, snoozedUntil, id: prev.id });
    }
    // Still closed, but the kind or its fields changed (e.g. a legacy row now sent as a task).
    else if (JSON.stringify(prev.data) !== JSON.stringify(item.data)) upsert.push({ ...prev, data: item.data, updatedAt: now });
  }

  const cutoff = Date.parse(now) - CLOSED_KEEP_MS;
  const deleteIds = mine
    .filter((e) => !latest.has(e.externalId))
    .filter((e) => (e.status === 'open' ? !keep.has(e.externalId) : e.closedAt !== null && Date.parse(e.closedAt) < cutoff))
    .map((e) => e.id);
  return { upsert, deleteIds };
}
