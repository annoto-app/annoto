import type { FeedData, FeedItemInput, FeedKind, FeedRejection, FeedUrgency, TaskReason, ThreadData, ThreadKind, TopTask } from './types';

const MAX_ITEMS = 100;
const MAX_TITLE = 140;
const MAX_ASK = 120;
const MAX_EXCERPT = 280;
const MAX_LABEL = 80;
const MAX_EXTERNAL_ID = 200;
const MAX_RELATED = 3;
const MAX_TOP_TASKS = 5;
const URGENCIES: readonly FeedUrgency[] = ['now', 'today', 'later'];
const KINDS: readonly FeedKind[] = ['ask', 'owed', 'task', 'project'];
const REASONS: readonly TaskReason[] = ['due', 'updated', 'mentioned'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function day(value: unknown): string | null {
  return typeof value === 'string' && DAY_RE.test(value) ? value : null;
}

function topTasks(value: unknown): TopTask[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((t: unknown): TopTask[] => {
    const r = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    const title = clip(r.title, MAX_TITLE);
    return title ? [{ key: clip(r.key, MAX_LABEL), title, status: clip(r.status, MAX_LABEL), due: day(r.due), url: httpsUrl(r.url) }] : [];
  }).slice(0, MAX_TOP_TASKS);
}

function count(value: unknown): number {
  return Number.isInteger(value) && (value as number) > 0 ? (value as number) : 0;
}

/** Title and kind-specific fields per kind, or the reason the item is refused. */
function kindFields(r: Record<string, unknown>, explicit: boolean, kind: FeedKind): { title: string; data: FeedData } | string {
  if (kind === 'task') {
    const title = clip(r.title, MAX_TITLE);
    if (!title) return 'title is required';
    const reason = REASONS.includes(r.reason as TaskReason) ? (r.reason as TaskReason) : null;
    return { title, data: { kind, key: clip(r.key, MAX_LABEL), status: clip(r.status, MAX_LABEL), reason, projectId: clip(r.project_id, MAX_LABEL), projectName: clip(r.project_name, MAX_LABEL) } };
  }
  if (kind === 'project') {
    const title = clip(r.name, MAX_TITLE);
    if (!title) return 'name is required';
    return { title, data: { kind, openCount: count(r.open_count), overdueCount: count(r.overdue_count), nextDue: day(r.next_due), topTasks: topTasks(r.top_tasks) } };
  }
  if (kind === 'owed') {
    if (!clip(r.who, MAX_LABEL)) return 'who is required for owed';
    const title = clip(r.title ?? r.ask, MAX_ASK);
    return title ? { title, data: threadData(r, kind) } : 'title is required';
  }
  // An item without kind is an ask written by an older client: its title is the ask and `who` is optional.
  if (explicit && !clip(r.who, MAX_LABEL)) return 'who is required for an ask';
  const title = explicit ? clip(r.ask ?? r.title, MAX_ASK) : clip(r.title, MAX_TITLE);
  if (!title) return explicit ? 'ask is required' : 'title is required';
  return { title, data: threadData(r, 'ask') };
}

/** An ask's or an owed item's fields. */
function threadData(r: Record<string, unknown>, kind: ThreadKind): ThreadData {
  const related = Array.isArray(r.related) ? r.related.map((x) => clip(x, MAX_LABEL)).filter((x): x is string => x !== null).slice(0, MAX_RELATED) : [];
  return {
    kind, whoOrg: clip(r.who_org, MAX_LABEL), related, askedAt: iso(r.occurred_at), excerpt: clip(r.excerpt, MAX_EXCERPT),
    projectId: clip(r.project_id, MAX_LABEL), projectName: clip(r.project_name, MAX_LABEL), noteId: null,
  };
}

/** The account a source was read from, as sent with its items: a short line of text, or null. */
export const parseAccount = (value: unknown): string | null => clip(value, MAX_LABEL);

function clip(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/** A UTC instant (`…Z`), so stored times compare correctly whatever offset the AI used. */
function iso(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * Validate what an AI sent to `home_set_items` (snake_case wire format). Items
 * missing an id or a title are refused one by one; every other field is
 * coerced to something safe to store and render as plain text.
 */
export function parseFeedItems(
  raw: unknown,
  now: string,
): { items: FeedItemInput[]; rejected: FeedRejection[]; keepIds: string[] } {
  if (!Array.isArray(raw)) return { items: [], rejected: [{ index: -1, reason: 'items must be an array' }], keepIds: [] };
  const items: FeedItemInput[] = [];
  const rejected: FeedRejection[] = [];
  // Ids of refused items: their stored rows must survive, not be treated as resolved.
  const keepIds: string[] = [];
  raw.forEach((entry: unknown, index) => {
    const r = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const externalId = typeof r.external_id === 'string' ? r.external_id.trim() : '';
    const validId = externalId.length > 0 && externalId.length <= MAX_EXTERNAL_ID;
    const refuse = (reason: string) => {
      rejected.push({ index, reason });
      if (validId) keepIds.push(externalId);
    };
    if (index >= MAX_ITEMS) return refuse(`at most ${MAX_ITEMS} items per snapshot`);
    if (!validId) return refuse('external_id is required (≤ 200 chars)');
    const explicit = r.kind !== undefined;
    if (explicit && !KINDS.includes(r.kind as FeedKind)) return refuse('kind must be ask, owed, task or project');
    const fields = kindFields(r, explicit, explicit ? (r.kind as FeedKind) : 'ask');
    if (typeof fields === 'string') return refuse(fields);
    // The column is NOT NULL; the real ask time, when sent, is data.askedAt.
    const occurredAt = iso(r.occurred_at) ?? now;
    items.push({
      externalId,
      title: fields.title,
      data: fields.data,
      who: clip(r.who, MAX_LABEL),
      where: clip(r.where, MAX_LABEL),
      url: httpsUrl(r.url),
      urgency: URGENCIES.includes(r.urgency as FeedUrgency) ? (r.urgency as FeedUrgency) : 'today',
      rank: Number.isInteger(r.rank) ? (r.rank as number) : index,
      occurredAt,
      lastActivityAt: iso(r.last_activity_at),
      due: day(r.due),
    });
  });
  return { items, rejected, keepIds };
}
