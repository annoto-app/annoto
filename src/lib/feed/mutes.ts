// Not relevant (docs/home.md#not-relevant): what the person told the Home to stop showing. A mute hides matching
// rows on every device (feed_mutes syncs), and home_get_items hands the list to AI clients so they stop sending them.
import { nameKey } from '../calendar/meetingPeople';
import { baseSource } from './source';
import { isThread, LOCAL_SOURCE, type FeedItem } from './types';

/** `similar` = this person's rows about the same thing, from any source; `person` = everything from them in one source. */
export type MuteScope = 'similar' | 'person';

export interface FeedMute {
  id: string;
  scope: MuteScope;
  who: string;
  /** The source of the row it was made on; `person` mutes only this source, in every account that reads it. */
  source: string;
  /** The row's words; `similar` mutes rows with most of these words. */
  title: string;
  createdAt: string;
}

/** Two wordings of one thing share at least this share of their words. */
const SAME_WORDS = 0.5;

const wordSet = (s: string): Set<string> => new Set(nameKey(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

/** Most of their words in common: the same thing, worded again.
 *  ponytail: words in common, not meaning; a rewording beyond half its words reads as something else. */
export function sameWords(a: string, b: string): boolean {
  const [x, y] = [wordSet(a), wordSet(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  const all = new Set([...x, ...y]).size;
  return all > 0 && shared / all >= SAME_WORDS;
}

/** What a mute is matched against: a row, or a promise about to become one. */
export interface Mutable { source: string; who: string | null; title: string }

export function isMuted(row: Mutable, mutes: readonly FeedMute[]): boolean {
  const who = nameKey(row.who ?? '');
  if (!who) return false;
  return mutes.some((m) => nameKey(m.who) === who && (m.scope === 'person' ? baseSource(m.source) === baseSource(row.source) : sameWords(row.title, m.title)));
}

/** The rows a person still sees: asks and owed items no mute matches. Tasks and projects are never muted. */
export function withoutMuted(items: FeedItem[], mutes: readonly FeedMute[]): FeedItem[] {
  return mutes.length ? items.filter((i) => !isThread(i.data) || !isMuted(i, mutes)) : items;
}

/** The mute list as AI clients read it in home_get_items: only what was muted on rows of a source the client `reads`, so one
 *  account's subject lines never reach another. The Home hides a muted row whoever sends it. */
export function mutedForClients(mutes: readonly FeedMute[], reads: (source: string) => boolean = () => true): { who: string; source?: string; about?: string }[] {
  return mutes
    .filter((m) => reads(m.source))
    .map((m) => (m.scope === 'person' ? { who: m.who, source: baseSource(m.source) } : { who: m.who, about: m.title }));
}

/** Not relevant this many times for one person in one source reads as "not from them, here". */
const OFFER_AFTER = 2;
/** Only while it is fresh: an old pair of rows is no reason to ask today. */
const OFFER_DAYS = 14;
const DAY_MS = 86_400_000;

export const muteKey = (m: Pick<FeedMute, 'who' | 'source'>): string => `${nameKey(m.who)}|${baseSource(m.source)}`;

export interface MuteOffer { who: string; source: string; title: string; times: number }

/**
 * Whom to offer to mute: someone with `OFFER_AFTER` rows from one source marked Not relevant lately, not muted there
 * yet and not `declined`; the most recent first. Never the person's own notes, which have no one to tune out.
 */
export function suggestMute(mutes: readonly FeedMute[], declined: readonly string[], now: Date): MuteOffer | null {
  const settled = new Set([...declined, ...mutes.filter((m) => m.scope === 'person').map(muteKey)]);
  const recent = mutes
    .filter((m) => m.scope === 'similar' && m.source !== LOCAL_SOURCE && !settled.has(muteKey(m)) && now.getTime() - Date.parse(m.createdAt) < OFFER_DAYS * DAY_MS)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const times = (m: FeedMute): number => recent.filter((x) => muteKey(x) === muteKey(m)).length;
  const found = recent.find((m) => times(m) >= OFFER_AFTER);
  return found ? { who: found.who, source: found.source, title: found.title, times: times(found) } : null;
}
