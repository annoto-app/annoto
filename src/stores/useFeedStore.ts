import { createStore } from 'zustand/vanilla';
import type { FeedRepo } from '../lib/db/FeedRepo';
import type { FeedItem, FeedRejection, FeedSync, RefreshStatus } from '../lib/feed/types';
import { parseFeedItems } from '../lib/feed/parse';
import { sortFeed } from '../lib/feed/sort';
import { feedTodoBlock, type NoteLink } from '../lib/feed/todo';
import { askProject } from '../lib/home/askProject';
import { LOCAL_SOURCE, localSnapshot, promiseInputs, type FoundPromise, type PromiseNote } from '../lib/home/promises';
import { nextMorning } from '../lib/feed/snooze';
import { isMuted, withoutMuted, type FeedMute, type MuteScope } from '../lib/feed/mutes';
import { newId, nowIso } from '../lib/db/ids';
import { DEFAULT_REFRESH_INTERVAL_MIN } from '../lib/ai/snippets';
import type { WorkspaceState } from './useWorkspaceStore';

/** What the feed needs from the rest of the app (the workspace store owns daily notes and tasks). */
export interface FeedDeps {
  captureBlock: WorkspaceState['captureBlock'];
  loadTasks(): Promise<void>;
  today(): string;
  /** Ask Rust to run the refresh command now (status arrives via `setRefresh`). */
  runRefresh(): Promise<void>;
  /** Save the Claude Code refresh preset; resolves to the saved command and interval. */
  enableClaudeCode(): Promise<{ refreshCommand: string; intervalMin: number }>;
  /** The note titled `name`, so a converted item links its person and project; absent = no links. */
  findNote?(name: string): NoteLink | null;
}

export interface SetItemsResult {
  accepted: number;
  removed: number;
  rejected: FeedRejection[];
}

export interface FeedState {
  /** Open items in display order. */
  items: FeedItem[];
  /** Items marked done or made a to-do, while they are remembered (CLOSED_KEEP_DAYS): what the Weekly review counts as kept. */
  closed: FeedItem[];
  syncs: FeedSync[];
  /** Last failed row action, shown to the user; cleared by the next action. */
  error: string | null;
  /** What the person marked Not relevant (lib/feed/mutes): rows it matches are left out of `items` and `closed`. */
  mutes: FeedMute[];
  /** The ask just marked done, snoozed `until` an instant, or muted, so it can be undone for a few seconds; null when there is none. */
  lastDone: { id: string; title: string; who: string | null; until?: string; mute?: FeedMute } | null;
  refresh: RefreshStatus;
  /** The user's refresh command ('' = none): when set, Annoto asks that AI itself. */
  refreshCommand: string;
  intervalMin: number;
  /** Where Claude Code is installed, or null when it isn't on the user's PATH. */
  claudePath: string | null;
  load(): Promise<void>;
  setItems(source: string, raw: unknown, clientName: string | null): Promise<SetItemsResult>;
  dismiss(id: string): Promise<void>;
  /** Promises found in `note` (lib/home/promises) replace the ones found there before, as rows of the local source.
   *  Resolves to the ones the Home shows: those no mute hides. */
  proposePromises(note: PromiseNote, found: FoundPromise[]): Promise<FoundPromise[]>;
  /** Not relevant: hides this row and, for `similar`, the same person's rows about the same thing; for `person`,
   *  everything from them in this row's source. Undo takes it back for a few seconds; Settings › Home later. */
  mute(id: string, scope: MuteScope): Promise<void>;
  /** Everything from `who` in `source`, with no row to start from (the offer after Not relevant); Undo takes it back. */
  mutePerson(who: string, source: string, title: string): Promise<void>;
  unmute(muteId: string): Promise<void>;
  /** Out of sight until tomorrow morning, still open and not a to-do (Linear's snooze). */
  snooze(id: string): Promise<void>;
  undoDone(): Promise<void>;
  /** A row marked done is open again, after its Undo is gone (Done today on the Home). */
  reopen(id: string): Promise<void>;
  clearDone(): void;
  toDaily(id: string): Promise<void>;
  toTask(id: string, dateIso: string): Promise<void>;
  setRefresh(status: RefreshStatus): void;
  setRefreshConfig(refreshCommand: string, intervalMin: number): void;
  setClaudePath(path: string | null): void;
  refreshNow(): Promise<void>;
  /** One click: make Claude Code the AI Annoto asks, then ask it now. */
  enableClaudeCode(): Promise<void>;
}

/**
 * Home feed state, kept apart from the workspace store: feed rows are written by
 * an external AI (MCP) and only touch notes through `captureBlock`.
 */
export function createFeedStore(repo: FeedRepo, deps: FeedDeps) {
  return createStore<FeedState>((set, get) => {
    async function guard(fn: () => Promise<void>): Promise<void> {
      set({ error: null });
      try {
        await fn();
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e) });
      }
    }

    async function convert(id: string, date: string | null): Promise<void> {
      const item = get().items.find((i) => i.id === id);
      if (!item) return;
      const taskId = newId();
      const block = feedTodoBlock(item, askProject(item, get().items), date, deps.today(), taskId, (name) => deps.findNote?.(name) ?? null);
      await deps.captureBlock('today', item.title, block);
      await repo.close(id, 'converted', taskId);
      await deps.loadTasks();
      await get().load();
    }

    // One note's promises at a time: each reads the local source and writes it whole.
    let promising: Promise<void> = Promise.resolve();

    return {
      items: [],
      closed: [],
      syncs: [],
      error: null,
      mutes: [],
      lastDone: null,
      refresh: { state: 'idle', at: null, error: null },
      refreshCommand: '',
      intervalMin: DEFAULT_REFRESH_INTERVAL_MIN,
      claudePath: null,
      load: async () => {
        // Promises from the person's notes are no AI client: they never say when "your AI" last wrote.
        const mutes = await repo.mutes();
        const all = withoutMuted(await repo.all(), mutes);
        set({ items: sortFeed(all), closed: all.filter((i) => i.status !== 'open'), mutes, syncs: (await repo.syncs()).filter((s) => s.source !== LOCAL_SOURCE) });
      },
      proposePromises: (note, found) => {
        const run = promising.then(async () => {
          const now = nowIso();
          const stored = await repo.all();
          const incoming = promiseInputs(found, note, stored, now, newId);
          await repo.applySnapshot(LOCAL_SOURCE, localSnapshot(stored, note.id, incoming), null, now);
          await get().load();
          // incoming is found, in order, with the full names rows are filed under.
          return found.filter((_, at) => !isMuted({ ...incoming[at], source: LOCAL_SOURCE }, get().mutes));
        });
        promising = run.then(() => undefined, () => undefined);
        return run;
      },
      setItems: async (source, raw, clientName) => {
        const now = nowIso();
        const { items, rejected, keepIds } = parseFeedItems(raw, now);
        // A payload that isn't a list at all must not read as "nothing is open any more".
        const whole = rejected.find((r) => r.index === -1);
        if (whole) throw new Error(whole.reason);
        const { removed } = await repo.applySnapshot(source, items, clientName, now, new Set(keepIds));
        await get().load();
        const { refresh } = get();
        if (refresh.state === 'running' && !refresh.done?.includes(source)) {
          set({ refresh: { ...refresh, done: [...(refresh.done ?? []), source] } });
        }
        return { accepted: items.length, removed, rejected };
      },
      dismiss: (id) => guard(async () => {
        const item = get().items.find((i) => i.id === id);
        await repo.close(id, 'dismissed', null);
        set({ lastDone: item ? { id, title: item.title, who: item.who } : null });
        await get().load();
      }),
      snooze: (id) => guard(async () => {
        const item = get().items.find((i) => i.id === id);
        const until = nextMorning(new Date());
        await repo.snooze(id, until);
        set({ lastDone: item ? { id, title: item.title, who: item.who, until } : null });
        await get().load();
      }),
      mute: (id, scope) => guard(async () => {
        const item = get().items.find((i) => i.id === id);
        if (!item?.who) return;
        const mute: FeedMute = { id: newId(), scope, who: item.who, source: item.source, title: item.title, createdAt: nowIso() };
        await repo.addMute(mute);
        set({ lastDone: { id, title: item.title, who: item.who, mute } });
        await get().load();
      }),
      mutePerson: (who, source, title) => guard(async () => {
        const mute: FeedMute = { id: newId(), scope: 'person', who, source, title, createdAt: nowIso() };
        await repo.addMute(mute);
        set({ lastDone: { id: mute.id, title, who, mute } });
        await get().load();
      }),
      unmute: (muteId) => guard(async () => {
        await repo.removeMute(muteId);
        await get().load();
      }),
      undoDone: () => guard(async () => {
        const done = get().lastDone;
        if (!done) return;
        if (done.mute) await repo.removeMute(done.mute.id);
        else if (done.until) await repo.snooze(done.id, null);
        else await repo.reopen(done.id);
        set({ lastDone: null });
        await get().load();
      }),
      reopen: (id) => guard(async () => {
        await repo.reopen(id);
        await get().load();
      }),
      clearDone: () => set({ lastDone: null }),
      // A promise due on a day keeps it: the to-do lands in today's note, dated.
      toDaily: (id) => guard(() => convert(id, get().items.find((i) => i.id === id)?.due ?? null)),
      toTask: (id, dateIso) => guard(() => convert(id, dateIso)),
      setRefresh: (status) => set({ refresh: status }),
      setRefreshConfig: (refreshCommand, intervalMin) => set({ refreshCommand, intervalMin }),
      setClaudePath: (claudePath) => set({ claudePath }),
      refreshNow: async () => {
        try {
          await deps.runRefresh();
        } catch (e) {
          set({ refresh: { state: 'error', at: nowIso(), error: e instanceof Error ? e.message : String(e) } });
        }
      },
      enableClaudeCode: async () => {
        try {
          const saved = await deps.enableClaudeCode();
          set({ refreshCommand: saved.refreshCommand, intervalMin: saved.intervalMin });
        } catch (e) {
          set({ refresh: { state: 'error', at: nowIso(), error: e instanceof Error ? e.message : String(e) } });
          return;
        }
        await get().refreshNow();
      },
    };
  });
}

export type FeedStore = ReturnType<typeof createFeedStore>;
