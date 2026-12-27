import { createStore } from 'zustand/vanilla';
import type { FeedRepo } from '../lib/db/FeedRepo';
import type { FeedItem, FeedRejection, FeedSync, RefreshStatus } from '../lib/feed/types';
import { parseAccount, parseFeedItems } from '../lib/feed/parse';
import { sortFeed } from '../lib/feed/sort';
import { feedTodoBlock, type NoteLink } from '../lib/feed/todo';
import { askProject } from '../lib/home/askProject';
import { LOCAL_SOURCE, localSnapshot, promiseInputs, type FoundPromise, type PromiseNote } from '../lib/home/promises';
import { nextMorning } from '../lib/feed/snooze';
import { isMuted, withoutMuted, type FeedMute, type MuteScope } from '../lib/feed/mutes';
import { newId, nowIso } from '../lib/db/ids';
import { DEFAULT_REFRESH_INTERVAL_MIN } from '../lib/ai/snippets';
import { overall } from '../lib/ai/accounts';
import type { AiAccount } from '../lib/ai/client';
import { accountOf, doubles, sourceFor } from '../lib/feed/source';
import type { WorkspaceState } from './useWorkspaceStore';

/** What the feed needs from the rest of the app (the workspace store owns daily notes and tasks). */
export interface FeedDeps {
  captureBlock: WorkspaceState['captureBlock'];
  loadTasks(): Promise<void>;
  today(): string;
  /** Ask Rust to read every account now, or one (how it goes arrives via `setRun`). */
  runRefresh(account?: string): Promise<void>;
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
  /** Every account's run, as one. */
  refresh: RefreshStatus;
  /** How each account's last run stands, by account id. */
  runs: Readonly<Record<string, RefreshStatus>>;
  /** The AI accounts that fill the Home, on this device; none on the web. */
  accounts: readonly AiAccount[];
  intervalMin: number;
  load(): Promise<void>;
  setItems(source: string, raw: unknown, clientName: string | null, account?: unknown): Promise<SetItemsResult>;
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
  setRun(account: string, status: RefreshStatus): void;
  setIntervalMin(intervalMin: number): void;
  setAccounts(accounts: readonly AiAccount[]): void;
  /** Takes an account's rows off the Home: all of them, or one source's (a connector turned off). */
  forgetSources(account: string, source?: string): Promise<void>;
  /** A new account reads places an AI connected by hand was reading: its rows there become the account's. */
  takeOver(account: string, sources: readonly string[]): Promise<void>;
  refreshNow(account?: string): Promise<void>;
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
      intervalMin: DEFAULT_REFRESH_INTERVAL_MIN,
      runs: {},
      accounts: [],
      load: async () => {
        // Promises from the person's notes are no AI client: they never say when "your AI" last wrote.
        const mutes = await repo.mutes();
        const syncs = (await repo.syncs()).filter((s) => s.source !== LOCAL_SOURCE);
        const twice = doubles(syncs);
        const all = withoutMuted(await repo.all(), mutes).filter((i) => !twice.has(i.source));
        set({ items: sortFeed(all), closed: all.filter((i) => i.status !== 'open'), mutes, syncs });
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
      setItems: async (source, raw, clientName, account) => {
        const now = nowIso();
        const { items, rejected, keepIds } = parseFeedItems(raw, now);
        // A payload that isn't a list at all must not read as "nothing is open any more".
        const whole = rejected.find((r) => r.index === -1);
        if (whole) throw new Error(whole.reason);
        const { removed } = await repo.applySnapshot(source, items, clientName, now, new Set(keepIds), parseAccount(account));
        await get().load();
        const run = get().runs[accountOf(source)];
        if (run?.state === 'running' && !run.done?.includes(source)) get().setRun(accountOf(source), { ...run, done: [...(run.done ?? []), source] });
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
      setRun: (account, status) => {
        const runs = { ...get().runs, [account]: status };
        set({ runs, refresh: overall(runs) });
      },
      setIntervalMin: (intervalMin) => set({ intervalMin }),
      setAccounts: (accounts) => {
        const known = new Set(accounts.map((a) => a.id));
        const runs = Object.fromEntries(Object.entries(get().runs).filter(([id]) => known.has(id)));
        set({ accounts, runs, refresh: overall(runs) });
      },
      forgetSources: (account, source) => guard(async () => {
        const gone = (await repo.syncs()).map((s) => s.source).filter((s) => s !== LOCAL_SOURCE && accountOf(s) === account && (source === undefined || s === source));
        for (const s of gone) await repo.removeSource(s, source !== undefined);
        await get().load();
      }),
      takeOver: (account, sources) => guard(async () => {
        const known = new Set((await repo.syncs()).map((s) => s.source));
        for (const s of sources) if (known.has(s)) await repo.moveSource(s, sourceFor(s, account));
        await get().load();
      }),
      refreshNow: async (account) => {
        try {
          await deps.runRefresh(account);
        } catch (e) {
          set({ refresh: { state: 'error', at: nowIso(), error: e instanceof Error ? e.message : String(e) } });
        }
      },
    };
  });
}

export type FeedStore = ReturnType<typeof createFeedStore>;
