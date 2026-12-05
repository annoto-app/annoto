import type { FeedSync, RefreshStatus } from './types';
import { DEFAULT_REFRESH_INTERVAL_MIN } from '../ai/snippets';

const MINUTE = 60_000;

export type SyncTone = 'never' | 'ok' | 'stale' | 'running' | 'error';

export const SOURCE_LABEL: Record<string, string> = { slack: 'Slack', gmail: 'Email', clickup: 'ClickUp', annoto: 'Your notes' };

export function sourceLabel(source: string): string {
  return SOURCE_LABEL[source] ?? source.charAt(0).toUpperCase() + source.slice(1);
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

/**
 * The Home sync line: when the AI last wrote the feed and through which client, or
 * the state of the refresh command when it is running or its last run failed after
 * the newest sync.
 */
export function syncLabel(
  syncs: FeedSync[],
  now: Date,
  intervalMin: number = DEFAULT_REFRESH_INTERVAL_MIN,
  refresh?: RefreshStatus,
  ai: string = 'your AI',
): { tone: SyncTone; text: string } {
  if (refresh?.state === 'running') {
    const done = refresh.done?.length ? ` · ${refresh.done.map((s) => `${sourceLabel(s)} ✓`).join(' ')}` : '';
    return { tone: 'running', text: `Asking ${ai}… ${elapsed(refresh.at, now)}${done}` };
  }
  const newest = syncs.length > 0 ? syncs.reduce((a, b) => (a.lastSyncedAt > b.lastSyncedAt ? a : b)) : null;
  if (refresh?.state === 'error' && refresh.at && (!newest || refresh.at > newest.lastSyncedAt)) {
    return { tone: 'error', text: 'Last refresh failed' };
  }
  if (!newest) return { tone: 'never', text: 'Never updated' };
  const age = now.getTime() - Date.parse(newest.lastSyncedAt);
  if (age > 2 * intervalMin * MINUTE) return { tone: 'stale', text: `Not updated for ${span(age)}` };
  const when = age < MINUTE ? 'just now' : `${span(age)} ago`;
  return { tone: 'ok', text: newest.clientName ? `Updated ${when} · ${newest.clientName}` : `Updated ${when}` };
}

/**
 * Who the refresh command asks, for UI copy: Claude Code when it runs `claude` (bare, by
 * path, or by a quoted path as the preset writes it), else "your AI".
 */
export function aiName(refreshCommand: string): string {
  return /^\s*(?:"(?:[^"]*[\\/])?claude(?:\.exe)?"|(?:\S*[\\/])?claude(?:\.exe)?)(?:\s|$)/.test(refreshCommand) ? 'Claude Code' : 'your AI';
}

/** Compact age for a feed row: `now`, `5m`, `2h`, `2d`. */
export function shortAge(iso: string, now: Date): string {
  const min = Math.floor((now.getTime() - Date.parse(iso)) / MINUTE);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
