/** Home feed: work items an external AI writes in through Annoto's MCP (spec 2026-10-18 §6.2). */
export type FeedUrgency = 'now' | 'today' | 'later';
export type FeedStatus = 'open' | 'dismissed' | 'converted';

/** The feed source of what Annoto finds in the person's notes (lib/home/promises). No AI client may write it (lib/mcp/tools.ts). */
export const LOCAL_SOURCE = 'annoto';

/** What an item is (spec 2026-10-18 LifeOS §5): someone asking, someone owing the person, a ClickUp task, a ClickUp project. */
export type FeedKind = ThreadKind | 'task' | 'project';
/** A thread between the person and someone: `ask` = they wait on the person; `owed` = the person waits on them. */
export type ThreadKind = 'ask' | 'owed';
/** Why a ClickUp task is on Today: due soon, recently updated, or the person was @mentioned. */
export type TaskReason = 'due' | 'updated' | 'mentioned';

/** One of a ClickUp project's most urgent open tasks, so its row can say what's next. */
export interface TopTask { key: string | null; title: string; status: string | null; due: string | null; url: string | null }

/** An ask or something owed: the same fields either way. */
export interface ThreadData {
  kind: ThreadKind; whoOrg: string | null; related: string[];
  /** When it was asked (ask) or asked for / promised (owed). */
  askedAt: string | null;
  /** The key sentence of the original message, verbatim: it travels with the ask into notes. */
  excerpt: string | null;
  /** The project it is about, as for a ClickUp task (slug and name). */
  projectId: string | null; projectName: string | null;
  /** The note it was found in, for a promise Annoto found in the person's notes (lib/home/promises); else null. */
  noteId: string | null;
}

/** Kind-specific fields, stored as JSON next to the common columns. */
export type FeedData =
  | ThreadData
  | { kind: 'task'; key: string | null; status: string | null; reason: TaskReason | null; projectId: string | null; projectName: string | null }
  | { kind: 'project'; openCount: number; overdueCount: number; nextDue: string | null; topTasks: TopTask[] };

export const isThread = (d: FeedData): d is ThreadData => d.kind === 'ask' || d.kind === 'owed';

/** One item as the AI describes it, after validation. */
export interface FeedItemInput {
  externalId: string;
  title: string;
  who: string | null;
  where: string | null;
  url: string | null;
  urgency: FeedUrgency;
  rank: number;
  occurredAt: string;
  /** Latest activity in the thread, when the AI said; null = unknown (never reopens a closed item). */
  lastActivityAt: string | null;
  due: string | null;
  data: FeedData;
}

export interface FeedItem extends Omit<FeedItemInput, 'lastActivityAt'> {
  /** Stored as occurredAt when the AI didn't say. */
  lastActivityAt: string;
  id: string;
  source: string;
  status: FeedStatus;
  convertedRef: string | null;
  closedAt: string | null;
  /** Snoozed: out of sight until this instant (ISO), though still open; null when not snoozed. */
  snoozedUntil: string | null;
  updatedAt: string;
}

export interface FeedSync {
  source: string;
  lastSyncedAt: string;
  clientName: string | null;
  /** Whose data it is, as the AI said: the mailbox's address, the chat's workspace. Null when it did not say. */
  account: string | null;
}


/** How a refresh stands: one account's last run, or all of them together (src-tauri/src/refresh.rs). */
export interface RefreshStatus {
  state: 'idle' | 'running' | 'ok' | 'error';
  at: string | null;
  error: string | null;
  /** Sources the running refresh has already written, in order. */
  done?: string[];
  /** The account that failed, when this stands for all of them (lib/ai/accounts `overall`). */
  account?: string;
}

/** Why an incoming item was refused; `index` is its position in the payload (-1 = the whole payload). */
export interface FeedRejection {
  index: number;
  reason: string;
}
