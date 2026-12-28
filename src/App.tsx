import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { createTauriClient } from './lib/db/tauriClient';
import { runMigrations } from './lib/db/migrations';
import { createRepos } from './lib/db/index';
import { catchUpSearch } from './lib/db/searchCatchUp';
import type { SqlClient } from './lib/db/SqlClient';
import { browserBootDeps, startSync, startWeb, startWebSync, webStoreOptions, type RunningSync, type SyncVault, type WebVault } from './lib/sync/webBoot';
import { desktopSyncDeps, desktopSyncEnv, desktopSyncVault, liveDesktopSync, type LiveDesktopSync } from './lib/sync/desktopSync';
import { reopenAfterRestart } from './lib/reopen';
import { savedTabs, saveTabs } from './lib/nav/savedTabs';
import { isThere } from './stores/isThere';
import type { OpenTabs } from './stores/useLayoutStore';
import { warnInConsole } from './lib/sync/scheduler';
import { withWriteHook } from './lib/sync/writeHook';
import type { SyncController } from './lib/sync/lock';
import type { StoredVault } from './lib/sync/keyStore';
import type { UnlockActions } from './lib/sync/vaultActions';
import { UnlockScreen } from './components/sync/UnlockScreen';
import { BootMessage } from './components/sync/BootMessage';
import { BootError } from './components/sync/BootError';
import { SyncProvider } from './stores/SyncContext';
import { createWorkspaceStore, type WorkspaceStore, type WorkspaceStoreOptions } from './stores/useWorkspaceStore';
import { WorkspaceProvider, useWorkspaceStoreApi } from './stores/WorkspaceContext';
import { createFeedStore, type FeedStore } from './stores/useFeedStore';
import { FeedProvider } from './stores/FeedContext';
import { createCalendarStore, type CalendarStore } from './stores/useCalendarStore';
import { CalendarProvider } from './stores/CalendarContext';
import { createListenStore, type ListenStore } from './stores/useListenStore';
import { ListenProvider } from './stores/ListenContext';
import { tauriListenClient, webListenClient } from './lib/listen/client';
import { tauriDictationClient, webDictationClient } from './lib/dictation/client';
import { createDictationStore, type DictationStore } from './stores/useDictationStore';
import { dictionaryWords, workspaceNames } from './lib/dictation/vocabulary';
import { DictationProvider } from './stores/DictationContext';
import { createMeaningStore, type MeaningStore } from './stores/useMeaningStore';
import { MeaningProvider } from './stores/MeaningContext';
import { MeaningIndexer } from './components/meaning/MeaningIndexer';
import { tauriMeaningClient } from './lib/meaning/client';
import { readNote } from './lib/meaning/readNote';
import { Dictation } from './components/dictation/Dictation';
import { TrashToast } from './components/trash/TrashToast';
import { TagUndoToast } from './components/tag/TagUndoToast';
import { VersionHistory } from './components/history/VersionHistory';
import { Reminders } from './components/reminders/Reminders';
import { ObjectLinks } from './components/peek/ObjectLinks';
import { DailyPromisePass } from './components/home/DailyPromisePass';
import { appendToNote, updateRecording } from './lib/listen/appendToNote';
import { tauriCalendarClient, webCalendarClient } from './lib/calendar/client';
import { adoptCalendarEventProperty } from './lib/calendar/meetingNotes';
import { workerParser } from './lib/calendar/workerParser';
import { todayIso } from './lib/date/day';
import { NavProvider, useNav, useLayout, useHistoryNav } from './stores/NavContext';
import { useLauncherBridge } from './lib/launcher/useLauncherBridge';
import { guardDrops } from './lib/capture/dropGuard';
import { useMcpBridge } from './lib/mcp/useMcpBridge';
import { useAiEvents } from './lib/ai/useAiEvents';
import { refreshNow } from './lib/ai/client';
import type { FeedRepo } from './lib/db/FeedRepo';
import { noteTitled } from './lib/feed/todo';
import { promiseNote } from './lib/home/promises';
import { logDone } from './lib/home/dayEnd';
import { findPromises, promisesAfterSummary, type AfterSummaryDeps } from './lib/home/findPromises';
import { promisesAfterMeetings } from './lib/home/prefs';
import { toggleSidebar } from './hooks/useSidebarHidden';
import { Sidebar } from './components/sidebar/Sidebar';
import { MainPane } from './components/MainPane';
import { CreateSheet } from './components/phone/CreateSheet';
import { PhoneBar } from './components/phone/PhoneBar';
import { PhoneSheets } from './components/phone/PhoneSheets';
import { useIsPhone } from './hooks/usePhone';
import { TabStrip } from './components/tabs/TabStrip';
import { SearchPalette, type PaletteView } from './components/search/SearchPalette';
import { ShortcutSheet } from './components/shortcuts/ShortcutSheet';
import { Toaster } from './components/toast/Toaster';
import { AiChangeNotice } from './components/ai-changes/AiChangeNotice';
import { useCreateObject, type OpenMode } from './components/search/useCreateObject';
import { comboOf, keysFor } from './lib/keymap/keymap';
import { restoreLauncherKeys } from './lib/keymap/launcherKeys';
import { watchFnLauncher } from './lib/keymap/fnKey';
import { restoreAnywhere } from './lib/dictation/anywhere';
import { browserStorage, markOnboarded, shouldOnboard } from './lib/onboarding/onboarding';
import { OnboardingWizard } from './components/onboarding/OnboardingWizard';
import { UpdateArrival } from './components/updates/UpdateScene';
import { WhatsNew } from './components/updates/WhatsNew';
import { browserNewsStorage, markSeen, newsAtStart } from './lib/updates/news';
import { needsTemplateChoice } from './lib/editor/template';

// Memoize boot at module scope so a React StrictMode double-mount (which fires the
// effect twice in dev) runs migrations and the search catch-up exactly once, sharing
// a single store. The DB seeds are race-safe on their own, but this also avoids
// duplicate reindexing and redundant client connections.
interface Booted {
  workspace: WorkspaceStore;
  feed: FeedStore;
  feedRepo: FeedRepo;
  calendar: CalendarStore;
  listen: ListenStore;
  dictation: DictationStore;
  /** Search by meaning; null in a browser. */
  meaning: MeaningStore | null;
  /** The web build's background sync; null on the desktop. */
  sync: SyncController | null;
  /** The Mac's sync, running or still to set up (Settings › Sync starts and stops it in place); null on the web. */
  desktopSync: LiveDesktopSync | null;
}

/** Ready, or (web, no keys in this browser) the unlock screen first. */
type Boot =
  | { kind: 'ready'; booted: Booted }
  | { kind: 'unlock'; actions: UnlockActions; finish(v: StoredVault, how: 'joined' | 'created'): Promise<Booted> };

/** Calendars refresh every 15 minutes while the window is shown (spec 2026-10-19 §4.2). */
const CALENDAR_REFRESH_MS = 15 * 60_000;
/** How often the recording's auto-stop rule is checked. */
const LISTEN_TICK_MS = 30_000;
/** MouseEvent.button of the mouse's side buttons. */
const MOUSE_BACK = 3;
const MOUSE_FORWARD = 4;

let bootPromise: Promise<Boot> | null = null;

/** The first pull's progress for the opening screen (I6): notes this browser holds so far, null before any. */
let notesReceived: number | null = null;
const progressListeners = new Set<() => void>();
function reportNotesReceived(n: number): void {
  notesReceived = n;
  for (const cb of progressListeners) cb();
}
function subscribeProgress(cb: () => void): () => void {
  progressListeners.add(cb);
  return () => progressListeners.delete(cb);
}
const receivedLine = (n: number): string => `${n} ${n === 1 ? 'note' : 'notes'} received`;

/** Settings › Sync after a Mac's join restarted the app (lib/reopen.ts); read once, at load. */
const REOPEN = reopenAfterRestart();

function bootApp(): Promise<Boot> {
  bootPromise ??= isTauri() ? bootDesktop() : bootWeb();
  return bootPromise;
}

async function bootDesktop(): Promise<Boot> {
  // The desktop app has its own SQLite file.
  const client = await createTauriClient();
  await runMigrations(client);
  const deps = desktopSyncDeps(client);
  // Sync must never stop the Mac from opening its notes.
  const vault = await desktopSyncVault(deps).catch((e: unknown) => {
    warnInConsole('starting sync failed', e);
    return null;
  });
  // As on the web, the app's repos wake the scheduler once it exists.
  let onWrite = () => {};
  let deviceId: string | undefined;
  const booted = await bootWorkspace(withWriteHook(client, () => onWrite()), true, { deviceId: () => deviceId });
  void booted.workspace.getState().catchUpSearch(() => catchUpSearch(client)); // behind the window, never before it
  /** Sync on a vault, or none: at start, and when Settings › Sync sets one up or disconnects, without a restart. */
  const launch = (v: SyncVault | null): RunningSync | null => {
    const running = v ? startSync(v, booted, desktopSyncEnv()) : null;
    onWrite = running ? running.scheduler.notifyWrite : () => {};
    deviceId = v?.stored.deviceId;
    return running;
  };
  return { kind: 'ready', booted: { ...booted, sync: null, desktopSync: liveDesktopSync(deps, launch, launch(vault)) } };
}

/** The web build (src/lib/sync/webBoot.ts): its database in a worker, the unlock screen when needed, then sync. */
async function bootWeb(): Promise<Boot> {
  const start = await startWeb({ ...browserBootDeps(), onJoinProgress: reportNotesReceived });
  const open = async (vault: WebVault): Promise<Booted> => {
    // The app's repos wake the scheduler once it exists; writes during the boot need no cycle (start runs one).
    let onWrite = () => {};
    const booted = await bootWorkspace(withWriteHook(vault.db, () => onWrite()), false, webStoreOptions(vault));
    void booted.workspace.getState().catchUpSearch(() => catchUpSearch(vault.db));
    const sync = startWebSync(vault, booted);
    onWrite = sync.scheduler.notifyWrite;
    return { ...booted, sync, desktopSync: null };
  };
  if (start.kind === 'ready') return { kind: 'ready', booted: await open(start.vault) };
  let finishing: Promise<Booted> | null = null;
  return { kind: 'unlock', actions: start.actions, finish: (v, how) => (finishing ??= start.finish(v, how).then(open)) };
}

/** The workspace on a migrated database, the same on both builds but for the desktop-only parts. */
async function bootWorkspace(client: SqlClient, desktop: boolean, options?: WorkspaceStoreOptions): Promise<Omit<Booted, 'sync' | 'desktopSync'>> {
  const repos = createRepos(client);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  // Search by meaning runs in the desktop app. Asked where its model stands without holding up the launch.
  const meaning = desktop ? createMeaningStore({ client: tauriMeaningClient, repo: repos.meaning, read: (id) => readNote(repos, id) }) : null;
  void meaning?.getState().init().catch((e: unknown) => console.warn('[annoto] search by meaning is not available:', e));
  const s = createWorkspaceStore(repos, pageTypeId, { ...options, meaning: meaning?.getState() });
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  await s.getState().loadTags();
  await s.getState().loadHabitCheckins();
  await s.getState().loadCollectionDefs();
  await s.getState().loadTasks();
  // What is ticked from here on, in any view, is what the Home counts as done today.
  s.subscribe((now, before) => { if (now.tasks !== before.tasks) logDone(before.tasks, now.tasks, todayIso()); });
  await s.getState().loadInbox();
  await s.getState().loadTrash();
  const feed = createFeedStore(repos.feed, {
    captureBlock: s.getState().captureBlock, loadTasks: s.getState().loadTasks, today: todayIso, runRefresh: refreshNow,
    findNote: (name) => noteTitled(s.getState().objects, s.getState().dailyNoteTypeId, name),
  });
  await feed.getState().load();
  const promiseDeps: AfterSummaryDeps = {
    note: (id) => promiseNote(s.getState().objects, s.getState().objectTypes, id),
    find: findPromises,
    propose: feed.getState().proposePromises,
  };
  const calendar = createCalendarStore(repos.calendar, desktop ? tauriCalendarClient : webCalendarClient, { now: () => new Date(), parse: workerParser() });
  // Web: no calendars yet. load() would prune the cache down to the (empty) list, so it is not called.
  if (desktop) {
    await calendar.getState().load();
    // An earlier build kept meeting links in a visible property: move them out of sight.
    await adoptCalendarEventProperty(s, calendar.getState().linkNote);
    // At launch from the cache, then from the links in the background.
    void calendar.getState().refreshAll();
    // ponytail: document.hidden is the window's visibility; a hidden window skips the refresh.
    setInterval(() => { if (!document.hidden) void calendar.getState().refreshAll(); }, CALENDAR_REFRESH_MS);
    // The window shown again after a while (closing only hides it): catch up at once.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void calendar.getState().refreshIfStale(CALENDAR_REFRESH_MS); });
  }
  // Meeting recording (spec 2026-10-19 meeting recording): the transcript and audio go into the note
  // at stop — through its open editor when it is open, so a pending edit cannot write over them.
  const listen = createListenStore(desktop ? tauriListenClient : webListenClient, {
    appendToNote: (noteId, blocks) => appendToNote(s, (id) => repos.objectDocs.get(id), noteId, blocks),
    saveAudio: (data, name) => repos.attachments.create({ name, mime: 'audio/webm', size: Math.floor((data.length * 3) / 4), data }),
    dropAudio: (id) => repos.attachments.deleteUnused([id]),
    setRecordingSummary: async (noteId, recordingId, summary) => {
      await updateRecording(s, (id) => repos.objectDocs.get(id), noteId, recordingId, { summary: summary.summary, moments: summary.key_moments });
      // What was promised in the meeting goes to the Home's Waiting on you, found by the same model (docs/home.md).
      // Unless turned off in Settings › Home: then only "Find promises" on a note looks.
      if (desktop && promisesAfterMeetings.get()) void promisesAfterSummary(promiseDeps, noteId, summary);
    },
    now: () => new Date(),
    storage: (() => { try { return window.localStorage; } catch { return null; } })(),
    // Back from System Settings, or a macOS prompt answered: read the permissions again.
    onFocus: (cb) => {
      window.addEventListener('focus', cb);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) cb(); });
    },
  });
  // Asks where the speech model stands; not awaited, so it never holds up the launch.
  void listen.getState().init();
  setInterval(() => listen.getState().tick(), LISTEN_TICK_MS);
  // Dictation (held shortcut in a note): the same speech model, then the summary engine tidies the text.
  // Names to spell right: the person's dictionary and names from the workspace.
  const dictation = createDictationStore(desktop ? tauriDictationClient : webDictationClient, {
    vocabulary: () => ({ words: dictionaryWords(), names: workspaceNames(s.getState().objects, s.getState().dailyNoteTypeId) }),
  });
  void dictation.getState().init();
  return { workspace: s, feed, feedRepo: repos.feed, calendar, listen, dictation, meaning };
}

/** Everything that lives under NavProvider. Exported for testing with an injected workspace store. */
export function WorkspaceShell() {
  const { closeTab, selectIndex, reopenTab, activeTabId } = useLayout();
  const { openTarget } = useNav();
  const { goBack, goForward } = useHistoryNav();
  const store = useWorkspaceStoreApi();
  useLauncherBridge(store, openTarget);
  useEffect(() => guardDrops(), []);
  // First launch on an empty workspace: the wizard instead of the app, decided once at mount.
  const [onboarding, setOnboarding] = useState(() =>
    shouldOnboard({ desktop: isTauri(), objectCount: store.getState().objects.length, storage: browserStorage() }));
  // The first start of a newer version says what changed, once (Settings › General has it afterwards).
  const [news, setNews] = useState(() => (isTauri() ? newsAtStart(browserNewsStorage(), { fresh: onboarding }) : null));
  useEffect(() => { if (isTauri()) markSeen(browserNewsStorage()); }, []);
  // null = closed; otherwise the palette is open and the mode decides whether a chosen
  // object reuses the active tab ('replace', via ⌘K) or opens in a new tab ('new-tab', via [+]/⌘T).
  const [search, setSearch] = useState<null | { mode: OpenMode; view: PaletteView }>(null);
  const openSearch = useCallback(() => setSearch({ mode: 'replace', view: 'search' }), []);
  const phone = useIsPhone();
  const [shortcuts, setShortcuts] = useState(false);
  const { types, create } = useCreateObject();
  // One type (and no template to choose): create it straight away; otherwise the palette asks.
  const [creating, setCreating] = useState(false);
  const newObject = useCallback(() => {
    if (phone) { setCreating(true); return; }
    if (types.length === 1 && !needsTemplateChoice(types[0].templates)) void create(types[0].id, '', 'replace');
    else setSearch({ mode: 'replace', view: 'create' });
  }, [phone, types, create]);

  useEffect(() => {
    void restoreLauncherKeys(); void restoreAnywhere();
    if (!isTauri()) return;
    const off = watchFnLauncher();
    return () => void off.then((stop) => stop());
  }, []);

  useEffect(() => {
    // The combos are the person's (Settings › Keyboard); ⌘1–9 stay fixed.
    const onKey = (e: KeyboardEvent) => {
      const combo = comboOf(e);
      if (onboarding || news || !combo?.startsWith('Mod+')) return;
      // The shortcut sheet toggles, as search does; nothing else reaches the app behind it.
      if (combo === keysFor('shortcuts')) { e.preventDefault(); if (!search) setShortcuts((s) => !s); return; }
      if (shortcuts) return;
      // Search toggles the palette (replace mode) even while open, so it can close itself.
      if (combo === keysFor('search')) { e.preventDefault(); setSearch((s) => (s ? null : { mode: 'replace', view: 'search' })); return; }
      // Tab shortcuts must not fire behind an open overlay (would mutate tabs unseen).
      if (search) return;
      const tab = /^Mod\+Digit([1-9])$/.exec(combo);
      if (combo === keysFor('newTab')) { e.preventDefault(); setSearch({ mode: 'new-tab', view: 'search' }); }
      else if (combo === keysFor('newObject')) { e.preventDefault(); newObject(); }
      else if (combo === keysFor('sidebar')) { e.preventDefault(); toggleSidebar(); }
      else if (combo === keysFor('closeTab')) { e.preventDefault(); closeTab(activeTabId); }
      else if (combo === keysFor('reopenTab')) { e.preventDefault(); reopenTab((t) => isThere(store.getState(), t)); }
      else if (combo === keysFor('back')) { e.preventDefault(); goBack(); }
      else if (combo === keysFor('forward')) { e.preventDefault(); goForward(); }
      else if (tab) { e.preventDefault(); selectIndex(Number(tab[1]) - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeTab, selectIndex, reopenTab, store, activeTabId, search, shortcuts, newObject, onboarding, news, goBack, goForward]);

  // The mouse's back and forward buttons (3 and 4), as in a browser.
  useEffect(() => {
    const onMouse = (e: MouseEvent) => {
      if (onboarding || news || search || shortcuts || (e.button !== MOUSE_BACK && e.button !== MOUSE_FORWARD)) return;
      e.preventDefault();
      if (e.button === MOUSE_BACK) goBack();
      else goForward();
    };
    window.addEventListener('mouseup', onMouse);
    return () => window.removeEventListener('mouseup', onMouse);
  }, [onboarding, news, search, shortcuts, goBack, goForward]);

  if (onboarding) return <OnboardingWizard onDone={() => { markOnboarded(browserStorage()); setOnboarding(false); }} />;

  return (
    <>
      <div className="app-shell">
        {phone ? null : <Sidebar onOpenSearch={openSearch} onNewObject={newObject} />}
        <div className="app-pane">
          {phone ? null : <TabStrip onNewTab={() => setSearch({ mode: 'new-tab', view: 'search' })} />}
          <MainPane onOpenSearch={openSearch} onNewObject={newObject} />
        </div>
      </div>
      {phone ? (
        <>
          <PhoneBar onNew={newObject} onSearch={openSearch} onBack={() => { setSearch(null); setCreating(false); }} />
          <PhoneSheets />
          {creating ? <CreateSheet onClose={() => setCreating(false)} /> : null}
        </>
      ) : null}
      <Dictation />
      <TrashToast />
      <TagUndoToast />
      <VersionHistory />
      <AiChangeNotice />
      <DailyPromisePass />
      <MeaningIndexer />
      <ObjectLinks />
      {/* The bottom of the window: toasts stack above the reminders card, so neither covers the other. */}
      <div className="app-bottom-dock" data-move-root="">
        <Toaster />
        <Reminders />
      </div>
      <SearchPalette
        open={search !== null}
        mode={search?.mode ?? 'replace'}
        view={search?.view ?? 'search'}
        onClose={() => setSearch(null)}
        onShowShortcuts={phone ? undefined : () => setShortcuts(true)}
      />
      {shortcuts ? <ShortcutSheet onClose={() => setShortcuts(false)} onOpenSettings={() => { setShortcuts(false); openTarget({ kind: 'settings', section: 'keyboard' }); }} /> : null}
      {news ? <WhatsNew {...news} onClose={() => setNews(null)} /> : null}
    </>
  );
}

/** Serves Annoto's MCP endpoint and follows the accounts' readings (src-tauri/src/mcp.rs, refresh.rs). */
function AiBridges({ booted }: { booted: Booted }) {
  useMcpBridge(booted.workspace, booted.feed, booted.feedRepo, booted.calendar);
  useAiEvents(booted.feed);
  return null;
}

/** The app on the tabs left open last time (lib/nav/savedTabs), and what keeps them for the next. */
function TabsShell({ workspace }: { workspace: WorkspaceStore }) {
  const [opening] = useState<OpenTabs>(() => {
    const saved = savedTabs(todayIso(), (t) => isThere(workspace.getState(), t));
    return REOPEN ? { targets: [...saved.targets.filter((t) => t.kind !== REOPEN.kind), REOPEN], active: saved.targets.filter((t) => t.kind !== REOPEN.kind).length } : saved;
  });
  return (
    <NavProvider initial={opening} onTabs={(tabs) => saveTabs(tabs, todayIso())}>
      <WorkspaceShell />
    </NavProvider>
  );
}

export default function App() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [booted, setBooted] = useState<Booted | null>(null);
  const [finishing, setFinishing] = useState<'joined' | 'created' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const received = useSyncExternalStore(subscribeProgress, () => notesReceived);
  // Back from an update: the window opens on the page the old version closed with.
  const [arriving] = useState(() => isTauri() && (newsAtStart(browserNewsStorage(), { fresh: false })?.arriving ?? false));

  useEffect(() => {
    let cancelled = false;
    bootApp()
      .then((b) => {
        if (cancelled) return;
        setBoot(b);
        if (b.kind === 'ready') setBooted(b.booted);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e ?? 'unknown error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <BootError error={error} />;
  if (!booted && boot?.kind === 'unlock') {
    if (finishing) {
      const detail = received !== null ? receivedLine(received) : finishing === 'joined' ? 'The first sync brings the vault to this browser.' : null;
      return <BootMessage title="Opening your notes…" detail={detail} />;
    }
    const finish = (v: StoredVault, how: 'joined' | 'created') => {
      setFinishing(how);
      boot.finish(v, how).then(setBooted, (e: unknown) => setError(e ?? 'unknown error'));
    };
    return <UnlockScreen actions={boot.actions} onJoined={(v) => finish(v, 'joined')} onCreated={(v) => finish(v, 'created')} />;
  }
  if (!booted && arriving) return <UpdateArrival />;
  // A join resumed at boot (its first pull was cut) reports its progress too.
  if (!booted) return received !== null ? <BootMessage title="Opening your notes…" detail={receivedLine(received)} /> : <BootMessage late title="Opening your notes…" />;

  return (
    <WorkspaceProvider store={booted.workspace}>
      <FeedProvider store={booted.feed}>
        <CalendarProvider store={booted.calendar}>
          <ListenProvider store={booted.listen}>
          <DictationProvider store={booted.dictation}>
          <MeaningProvider store={booted.meaning}>
          <SyncProvider controller={booted.sync} desktop={booted.desktopSync}>
          <AiBridges booted={booted} />
          <TabsShell workspace={booted.workspace} />
          </SyncProvider>
          </MeaningProvider>
          </DictationProvider>
          </ListenProvider>
        </CalendarProvider>
      </FeedProvider>
    </WorkspaceProvider>
  );
}
