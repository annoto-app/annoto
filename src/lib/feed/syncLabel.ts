import type { FeedSync, RefreshStatus } from './types';
import { DEFAULT_REFRESH_INTERVAL_MIN } from '../ai/snippets';
import { accountOf, baseSource } from './source';

const MINUTE = 60_000;

export type SyncTone = 'never' | 'ok' | 'stale' | 'running' | 'error';

export const SOURCE_LABEL: Record<string, string> = { slack: 'Slack', gmail: 'Email', clickup: 'ClickUp', github: 'GitHub', annoto: 'Your notes' };

export function sourceLabel(source: string): string {
  const base = baseSource(source);
  return SOURCE_LABEL[base] ?? base.charAt(0).toUpperCase() + base.slice(1).replace(/-/g, ' ');
}

/** `m:ss` since `startIso`. */
function elapsed(startIso: string | null, now: Date): string {
  const s = startIso ? Math.max(0, Math.floor((now.getTime() - Date.parse(startIso)) / 1000)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function span(ms: number): string {
  const min = Math.floor(ms / MINUTE);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
}

/** One source of the Home: whose data, and how long ago the AI last brought it. */
export interface SourceLine { source: string; name: string; account: string | null; age: string; stale: boolean }

/** A source is stale after two missed refreshes. */
const isStale = (sync: FeedSync, now: Date, intervalMin: number): boolean => now.getTime() - Date.parse(sync.lastSyncedAt) > 2 * intervalMin * MINUTE;

const ageOf = (iso: string, now: Date): number => now.getTime() - Date.parse(iso);

export function sourceLines(syncs: FeedSync[], now: Date, intervalMin: number = DEFAULT_REFRESH_INTERVAL_MIN): SourceLine[] {
  return syncs.map((s) => {
    const age = ageOf(s.lastSyncedAt, now);
    return { source: s.source, name: sourceLabel(s.source), account: s.account, age: age < MINUTE ? 'just now' : `${span(age)} ago`, stale: isStale(s, now, intervalMin) };
  });
}

/** Whether an account's last reading failed: news until that account writes again, however fresh the others are. */
export const isFailing = (syncs: FeedSync[], run: RefreshStatus | undefined, account = run?.account): boolean =>
  run?.state === 'error' && run.at !== null && !syncs.some((s) => (!account || accountOf(s.source) === account) && s.lastSyncedAt >= (run.at ?? ''));

/**
 * The Home sync line: when the AI last wrote the feed, which sources it has stopped bringing, or
 * how the refresh stands when it is running or its last run failed after the newest sync.
 */
export function syncLabel(
  syncs: FeedSync[],
  now: Date,
  intervalMin: number = DEFAULT_REFRESH_INTERVAL_MIN,
  refresh?: RefreshStatus,
): { tone: SyncTone; text: string } {
  if (refresh?.state === 'running') {
    const done = refresh.done?.length ? ` · ${refresh.done.map((s) => `${sourceLabel(s)} ✓`).join(' ')}` : '';
    return { tone: 'running', text: `Reading… ${elapsed(refresh.at, now)}${done}` };
  }
  const newest = syncs.length > 0 ? syncs.reduce((a, b) => (a.lastSyncedAt > b.lastSyncedAt ? a : b)) : null;
  if (isFailing(syncs, refresh)) return { tone: 'error', text: 'Last refresh failed' };
  if (!newest) return { tone: 'never', text: 'Never updated' };
  const age = now.getTime() - Date.parse(newest.lastSyncedAt);
  if (age > 2 * intervalMin * MINUTE) return { tone: 'stale', text: `Not updated for ${span(age)}` };
  const when = age < MINUTE ? 'just now' : `${span(age)} ago`;
  // One source kept fresh must not hide another the AI no longer reaches: its rows here are old.
  const left = syncs.filter((s) => isStale(s, now, intervalMin)).sort((a, b) => a.lastSyncedAt.localeCompare(b.lastSyncedAt));
  if (left.length > 0) return { tone: 'stale', text: `${[...new Set(left.map((s) => sourceLabel(s.source)))].join(', ')} not updated for ${span(ageOf(left[0].lastSyncedAt, now))}` };
  return { tone: 'ok', text: `Updated ${when}` };
}

/** Compact age for a feed row: `now`, `5m`, `2h`, `2d`. */
export function shortAge(iso: string, now: Date): string {
  const min = Math.floor((now.getTime() - Date.parse(iso)) / MINUTE);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
