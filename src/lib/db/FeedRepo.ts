import type { SqlClient } from './SqlClient';
import { nowIso } from './ids';
import { CLOSED_KEEP_DAYS, planSnapshot } from '../feed/snapshot';
import type { FeedData, FeedItem, FeedItemInput, FeedKind, FeedStatus, FeedSync, FeedUrgency } from '../feed/types';
import type { FeedMute, MuteScope } from '../feed/mutes';

/** Home feed rows written by an external AI (spec 2026-10-18 §6.2). */
export interface FeedRepo {
  all(): Promise<FeedItem[]>;
  syncs(): Promise<FeedSync[]>;
  applySnapshot(
    source: string,
    incoming: FeedItemInput[],
    clientName: string | null,
    now?: string,
    keep?: ReadonlySet<string>,
    account?: string | null,
  ): Promise<{ upserted: number; removed: number }>;
  /** What a source brought, and that it ever did. With `keepClosed` the rows the person closed stay, out of sight, so they
   *  do not come back as new when the source does. */
  removeSource(source: string, keepClosed?: boolean): Promise<void>;
  /** Files what `from` brought under `to`, closed rows included, for a new reader of the same place. */
  moveSource(from: string, to: string, now?: string): Promise<void>;
  close(id: string, status: 'dismissed' | 'converted', convertedRef: string | null, now?: string): Promise<void>;
  /** Undo a close: the item is open again. */
  reopen(id: string, now?: string): Promise<void>;
  /** Snooze an open item until `until` (ISO), or wake it with null. It stays open. */
  snooze(id: string, until: string | null, now?: string): Promise<void>;
  /** What the person marked Not relevant, the newest first. */
  mutes(): Promise<FeedMute[]>;
  addMute(mute: FeedMute): Promise<void>;
  removeMute(id: string): Promise<void>;
}

interface Row {
  id: string; source: string; external_id: string; title: string; who: string | null; where_label: string | null;
  url: string | null; urgency: string; rank: number; occurred_at: string; last_activity_at: string; due: string | null;
  status: string; converted_ref: string | null; closed_at: string | null; updated_at: string;
  kind: string; data: string | null; snoozed_until: string | null;
}

/** Empty kind-specific fields, for rows written before kinds existed or with unreadable JSON. */
function emptyData(kind: string): FeedData {
  if (kind === 'task') return { kind, key: null, status: null, reason: null, projectId: null, projectName: null };
  if (kind === 'project') return { kind, openCount: 0, overdueCount: 0, nextDue: null, topTasks: [] };
  return { kind: kind === 'owed' ? 'owed' : 'ask', whoOrg: null, related: [], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null };
}

function readData(kind: string, json: string | null): FeedData {
  if (!json) return emptyData(kind);
  try {
    const data = JSON.parse(json) as FeedData;
    if (!data || data.kind !== (kind as FeedKind)) return emptyData(kind);
    // Rows stored before a field existed (a project's top tasks, an ask's excerpt) read it as empty.
    return { ...emptyData(kind), ...data } as FeedData;
  } catch {
    return emptyData(kind);
  }
}

function fromRow(r: Row): FeedItem {
  return {
    id: r.id, source: r.source, externalId: r.external_id, title: r.title, who: r.who, where: r.where_label, url: r.url,
    urgency: r.urgency as FeedUrgency, rank: r.rank, occurredAt: r.occurred_at, lastActivityAt: r.last_activity_at,
    due: r.due, status: r.status as FeedStatus, convertedRef: r.converted_ref, closedAt: r.closed_at,
    snoozedUntil: r.snoozed_until ?? null, updatedAt: r.updated_at,
    data: readData(r.kind, r.data),
  };
}

export function createFeedRepo(db: SqlClient): FeedRepo {
  async function all(): Promise<FeedItem[]> {
    return (await db.select<Row>('SELECT * FROM feed_items ORDER BY source, rank')).map(fromRow);
  }

  return {
    all,
    async syncs() {
      const rows = await db.select<{ source: string; last_synced_at: string; client_name: string | null; account: string | null }>(
        'SELECT source, last_synced_at, client_name, account FROM feed_sync ORDER BY source',
      );
      return rows.map((r) => ({ source: r.source, lastSyncedAt: r.last_synced_at, clientName: r.client_name, account: r.account }));
    },
    async applySnapshot(source, incoming, clientName, now = nowIso(), keep = new Set<string>(), account = null) {
      const { upsert, deleteIds } = planSnapshot(await all(), incoming, source, now, undefined, keep);
      for (const i of upsert) {
        await db.execute(
          `INSERT OR REPLACE INTO feed_items
             (id, source, external_id, title, who, where_label, url, urgency, rank, occurred_at, last_activity_at, due, status, converted_ref, closed_at, updated_at, kind, data, snoozed_until)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [i.id, i.source, i.externalId, i.title, i.who, i.where, i.url, i.urgency, i.rank, i.occurredAt, i.lastActivityAt, i.due, i.status, i.convertedRef, i.closedAt, i.updatedAt, i.data.kind, JSON.stringify(i.data), i.snoozedUntil],
        );
      }
      for (const id of deleteIds) await db.execute('DELETE FROM feed_items WHERE id = ?', [id]);
      await db.execute('INSERT OR REPLACE INTO feed_sync (source, last_synced_at, client_name, account) VALUES (?, ?, ?, ?)', [source, now, clientName, account]);
      return { upserted: upsert.length, removed: deleteIds.length };
    },
    async reopen(id, now = nowIso()) {
      await db.execute("UPDATE feed_items SET status = 'open', converted_ref = NULL, closed_at = NULL, updated_at = ? WHERE id = ?", [now, id]);
    },
    async snooze(id, until, now = nowIso()) {
      await db.execute('UPDATE feed_items SET snoozed_until = ?, updated_at = ? WHERE id = ?', [until, now, id]);
    },
    async mutes() {
      const rows = await db.select<{ id: string; scope: string; who: string; source: string; title: string; created_at: string }>(
        'SELECT * FROM feed_mutes ORDER BY created_at DESC, id',
      );
      return rows.map((r) => ({ id: r.id, scope: (r.scope === 'person' ? 'person' : 'similar') as MuteScope, who: r.who, source: r.source, title: r.title, createdAt: r.created_at }));
    },
    async addMute(m) {
      await db.execute('INSERT OR IGNORE INTO feed_mutes (id, scope, who, source, title, created_at) VALUES (?, ?, ?, ?, ?, ?)', [m.id, m.scope, m.who, m.source, m.title, m.createdAt]);
    },
    async removeMute(id) {
      await db.execute('DELETE FROM feed_mutes WHERE id = ?', [id]);
    },
    async moveSource(from, to, now = nowIso()) {
      await db.execute('DELETE FROM feed_items WHERE source = ? AND external_id IN (SELECT external_id FROM feed_items WHERE source = ?)', [from, to]);
      await db.execute('UPDATE feed_items SET source = ?, updated_at = ? WHERE source = ?', [to, now, from]);
      await db.execute('INSERT OR IGNORE INTO feed_sync (source, last_synced_at, client_name, account) SELECT ?, last_synced_at, client_name, account FROM feed_sync WHERE source = ?', [to, from]);
      await db.execute('DELETE FROM feed_sync WHERE source = ?', [from]);
    },
    async removeSource(source, keepClosed = false) {
      await db.execute(`DELETE FROM feed_items WHERE source = ?${keepClosed ? " AND status = 'open'" : ''}`, [source]);
      await db.execute('DELETE FROM feed_sync WHERE source = ?', [source]);
    },
    async close(id, status, convertedRef, now = nowIso()) {
      await db.execute('UPDATE feed_items SET status = ?, converted_ref = ?, closed_at = ?, updated_at = ? WHERE id = ?', [status, convertedRef, now, now, id]);
    },
  };
}

/** At start: closed rows of a source that has not synced for CLOSED_KEEP_DAYS, closed at least that long ago. A source
 *  that still syncs drops its own old closed rows when a refresh stops listing them (planSnapshot). */
export async function pruneClosedFeedItems(db: SqlClient, now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - CLOSED_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await db.execute(
    `DELETE FROM feed_items WHERE status <> 'open' AND closed_at < ?
       AND source NOT IN (SELECT source FROM feed_sync WHERE last_synced_at >= ?)`,
    [cutoff, cutoff],
  );
}
