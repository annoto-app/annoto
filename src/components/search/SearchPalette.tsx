import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav, useLayout } from '../../stores/NavContext';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { isPhone } from '../../hooks/usePhone';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import { todayIso } from '../../lib/date/day';
import { firstWeekday } from '../../lib/date/firstWeekday';
import { reviewableWeek, weekOf, weekTitle } from '../../lib/review/week';
import { AudioLines, CalendarPlus, CalendarRange, FileDown, Handshake, History, Keyboard, LayoutTemplate, Sparkles } from 'lucide-react';
import { openVersionHistory } from '../history/historyStore';
import { Search, Plus, Inbox, ChevronLeft, FileText } from '../../lib/icons/ui';
import { DsIcon } from '../../lib/icons/DsIcon';
import { objectLabel } from '../../lib/objectLabel';
import type { ObjectType } from '../../types/domain';
import type { SearchHit } from '../../lib/db/SearchRepo';
import type { ViewTarget } from '../../lib/nav/target';
import { needsTemplateChoice, templateOptions, templateTitle, templateVars, type TemplateOption } from '../../lib/editor/template';
import { useCreateObject, type OpenMode } from './useCreateObject';
import { useExportObject } from '../export/useExportObject';
import { useDesktopSync, useIsWebBuild } from '../../stores/syncController';
import { formatCombo, isMac, useKeymap } from '../../lib/keymap/keymap';
import { useWritingModel } from '../../hooks/useWritingModel';
import { useFindPromises } from '../home/useFindPromises';
import { useListenSelector } from '../../stores/ListenContext';
import { looksLikeQuestion, questionWords } from '../../lib/ai/ask';
import { matchPieces, titleMatches } from '../../lib/search/matchText';
import { useTheme } from '../../hooks/useTheme';
import { refMeta } from '../object-chip/refMeta';
import { listsFor, newOfType, pagesFor, sectionsFor, startsWords, type Place } from './places';
import { useAskNotes } from './useAskNotes';
import { useNearNotes } from './useNearNotes';
import { AskAnswer } from './AskAnswer';
import { revealLine } from '../../lib/editor/reveal';
import { IconButton } from '../ui/IconButton';
import { fieldTarget } from '../../lib/dictation/targets';
import { useDictationSelector, useDictationStoreApi } from '../../stores/DictationContext';
import { shortcutLabel } from '../settings/keys';
import { Kbd } from '../ui/Kbd';
import { EmptyState } from '../ui/EmptyState';
import { Scrim } from '../ui/Dialog';
import { toggleSidebar, useSidebarHidden } from '../../hooks/useSidebarHidden';

/** ask: Ask your notes, the answer over the notes it came from. */
export type PaletteView = 'search' | 'create' | 'template' | 'ask';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 'new-tab' opens what is chosen in a new tab ([+]/⌘T); 'replace' reuses the active tab (⌘K). ⌘↵ always opens a new tab. */
  mode?: OpenMode;
  /** 'create' opens straight on the type step (sidebar +, ⌘N). */
  view?: PaletteView;
  /** Opens the sheet of every shortcut (⌘/); without it the palette doesn't offer it. */
  onShowShortcuts?: () => void;
}

type Entry =
  /** `snippet`: the note's words around the match, when the title alone doesn't say why it was found. `answer`: in Ask,
   *  the lines of the note behind the answer. */
  | { key: string; kind: 'object'; objectId: string; title: string; type?: ObjectType; meta?: string; snippet?: string; answer?: { lines: string[]; words: string[] } }
  /** A page, a day, a Settings section, a tag or a collection to open. */
  | { key: string; kind: 'place'; place: Place }
  /** "new book Dune": a Book titled Dune. */
  | { key: string; kind: 'newOf'; type: ObjectType; title: string }
  | { key: string; kind: 'theme' }
  | { key: string; kind: 'create' | 'today' | 'inbox' | 'shortcuts' | 'sidebar' }
  /** Opens the Weekly review: this week, or last week on a Monday. */
  | { key: string; kind: 'week'; start: string }
  | { key: string; kind: 'export'; objectId: string; title: string }
  /** Opens the version history of the object on screen. */
  | { key: string; kind: 'history'; objectId: string; title: string }
  /** Finds the promises in the note on screen, for the Home (docs/home.md). */
  | { key: string; kind: 'promises'; objectId: string; title: string }
  /** Stars or unstars the open object (#28). */
  | { key: string; kind: 'favorite'; objectId: string; title: string; starred: boolean }
  | { key: string; kind: 'type'; type: ObjectType }
  | { key: string; kind: 'fromTemplate'; type: ObjectType }
  | { key: string; kind: 'template'; type: ObjectType; option: TemplateOption }
  /** Ask your notes: the query as a question to the writing model. */
  | { key: string; kind: 'ask' };

interface Section { label: string; entries: Entry[]; empty?: string }

const RECENT_COUNT = 6;
/** Notes that say what was typed in other words (docs/search-by-meaning.md): under those that hold the words. */
const BY_MEANING = 'By meaning';
/** The notes found by meaning that the words did not find already. */
const notListed = (near: readonly SearchHit[], results: readonly SearchHit[]): SearchHit[] => near.filter((n) => !results.some((r) => r.objectId === n.objectId));
/** A search that asks for the favorite action rather than an object. */
const FAVORITE_QUERY = /^(fav|star|unstar)/i;
/** What Enter does on the chosen row, shown on it (the launcher's hint pill). */
const HINT: Record<Entry['kind'], string> = {
  object: 'Open', type: 'Create', create: 'Create', today: 'Capture', inbox: 'Capture', export: 'Export', history: 'Open', favorite: 'Star', fromTemplate: 'Choose', template: 'Create', shortcuts: 'Show', sidebar: 'Switch', ask: 'Ask', week: 'Open', promises: 'Find', place: 'Open', newOf: 'Create', theme: 'Switch',
};

/** ⌘K commands "New <type> from template…" whose words all appear in what was typed. */
function matchesCommand(label: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => label.toLowerCase().includes(w));
}
const fromTemplateLabel = (type: ObjectType): string => `New ${type.name} from template…`;

const matchesExport = startsWords(['export', 'as', 'markdown', 'md']);
const matchesShortcuts = startsWords(['keyboard', 'shortcuts', 'keys', 'hotkeys']);
const matchesSidebar = startsWords(['hide', 'show', 'sidebar', 'toggle', 'side', 'panel']);
const matchesHistory = startsWords(['version', 'versions', 'history', 'restore', 'undo', 'older', 'previous']);
const matchesWeek = startsWords(['weekly', 'week', 'review', 'recap', 'summary']);
const matchesPromises = startsWords(['find', 'promises', 'promise', 'commitments', 'owe', 'owed', 'waiting']);
const matchesTheme = startsWords(['switch', 'theme', 'dark', 'light', 'appearance', 'mode']);

function TintedIcon({ color, children }: { color?: string | null; children: ReactNode }) {
  const c = asTypeColor(color);
  return <span className="app-palette__ic" style={c ? { color: `var(--type-${c}-solid)`, background: `var(--type-${c}-soft)` } : undefined}>{children}</span>;
}
function TypeIcon({ type }: { type?: ObjectType }) {
  return <TintedIcon color={type?.color}>{resolveTypeIcon(type?.icon)}</TintedIcon>;
}

const PLACE_ICON = { home: 'Home', calendar: 'Calendar', day: 'Calendar', inbox: 'Inbox', tasks: 'CheckSq', trash: 'Trash', settings: 'Settings', tag: 'Hash', collection: 'Grid' } as const;
function PlaceIcon({ place }: { place: Place }) {
  const glyph = PLACE_ICON[place.target.kind as keyof typeof PLACE_ICON];
  return <TintedIcon color={place.color}>{place.icon ? resolveTypeIcon(place.icon) : <DsIcon name={glyph} />}</TintedIcon>;
}

/** The note's words around what was typed, those in bold; `whole`, a line to read to its end. */
function Snippet({ text, query, whole }: { text: string; query: string; whole?: boolean }) {
  return (
    <span className={`app-palette__snip${whole ? ' app-palette__snip--whole' : ''}`}>
      {matchPieces(text, query).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}
    </span>
  );
}

export function SearchPalette({ open, onClose, mode = 'replace', view: initialView = 'search', onShowShortcuts }: Props) {
  const sidebarHidden = useSidebarHidden();
  const results = useWorkspaceSelector((s) => s.searchResults);
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const runSearch = useWorkspaceSelector((s) => s.runSearch);
  const catchingUp = useWorkspaceSelector((s) => s.searchCatchingUp);
  const captureToToday = useWorkspaceSelector((s) => s.captureToToday);
  const captureToInbox = useWorkspaceSelector((s) => s.captureToInbox);
  const toggleFavorite = useWorkspaceSelector((s) => s.toggleFavorite);
  const { openTarget, currentTarget } = useNav();
  const { openInNewTab } = useLayout();
  const { types, create } = useCreateObject();
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const exportObject = useExportObject();
  const web = useIsWebBuild();
  const canExport = !web;
  const syncs = useDesktopSync() !== null || web;
  const tags = useWorkspaceSelector((s) => s.tags);
  const collectionDefs = useWorkspaceSelector((s) => s.collectionDefs);
  const pageTypeId = useWorkspaceSelector((s) => s.pageTypeId);
  const { theme, toggle: toggleTheme } = useTheme();
  const keysFor = useKeymap();
  const [q, setQ] = useState('');
  const [view, setView] = useState<PaletteView>(initialView);
  // The template step: which type it creates, and the step Esc goes back to.
  const [picking, setPicking] = useState<{ type: ObjectType; back: PaletteView } | null>(null);
  const [active, setActive] = useState(0);
  const paletteRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const canAsk = useWritingModel();
  const findPromisesIn = useFindPromises();
  const writingModel = useListenSelector((s) => s.summaryModel);
  const asking = useAskNotes();
  const resetAsk = asking.reset;
  const askState = asking.state;
  const askedQuestion = askState.status === 'idle' ? '' : askState.question;
  const dictation = useDictationStoreApi();
  const listening = useDictationSelector((s) => s.phase === 'starting' || s.phase === 'listening');
  const askBlocked = writingModel.state === 'ready' ? null : writingModel.state === 'downloading'
    ? `The writing model is downloading (${Math.floor(writingModel.progress * 100)}%). Ask works once it is there.`
    : 'Ask needs the writing model. It comes with meeting recording: Settings › Meeting recording.';

  /** One step back (template → where it came from, types → search); undefined when already on the search. */
  function goBack(): true | undefined {
    if (view === 'template') { setView(picking?.back ?? 'create'); return true; }
    if (view === 'create') { setView('search'); return true; }
    if (view === 'ask') { asking.reset(); setView('search'); return true; }
    return undefined;
  }

  /** Ask by voice: dictation fills the box, hands-free, in place of what is typed; a click while it listens ends it. */
  function dictateQuestion(): void {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    if (!listening) input.select();
    const target = fieldTarget(input);
    if (target) dictation.getState().toggle(target);
  }

  function startTemplateStep(type: ObjectType, back: PaletteView): void {
    setPicking({ type, back });
    setView('template');
  }
  // The only type, when it has templates to choose from: ⌘N skips its one-row type step.
  const soleRef = useRef<ObjectType | null>(null);
  useEffect(() => { soleRef.current = types.length === 1 && needsTemplateChoice(types[0].templates) ? types[0] : null; });

  // Esc steps back (goBack) before it closes the palette.
  // Opening or creating something moves the person on: focus must not spring back to
  // (and ring) whatever sidebar item or button was focused before the palette.
  const movedOn = useRef(false);
  useEffect(() => { if (open) movedOn.current = false; }, [open]);
  useFocusTrap(paletteRef, {
    onEscape: () => goBack() ?? onClose(),
    active: open,
    restoreFocus: () => !movedOn.current,
  });
  // The field owns focus in both steps (the trap would pick the back button); runs after the trap's own focus.
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open, view]);
  // Start fresh each time the palette opens.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on open
    setQ('');
    const sole = initialView === 'create' ? soleRef.current : null;
    setPicking(sole ? { type: sole, back: 'search' } : null);
    setView(sole ? 'template' : initialView);
    resetAsk();
    void runSearch('');
  }, [open, initialView, runSearch, resetAsk]);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => void runSearch(q), 120);
    return () => clearTimeout(id);
  }, [q, open, runSearch, catchingUp]); // again once search has caught up with the notes
  // A new list starts at its first row. In the create steps the field is the title, so typing keeps the highlight.
  const listKey = view === 'search' ? `search:${q}` : `${view}:${picking?.type.id ?? ''}`;
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on a new list only
  useEffect(() => setActive(0), [listKey]);

  /** An object's row: its type, and what tells it from another of the same name (a meeting's day). */
  const objectEntry = useMemo(() => {
    const types = new Map(objectTypes.map((t) => [t.id, t]));
    const byId = new Map(objects.map((o) => [o.id, o]));
    const today = todayIso();
    return (objectId: string, title: string, snippet?: string): Entry => {
      const obj = byId.get(objectId);
      const type = obj && types.get(obj.typeId);
      const meta = (obj && refMeta(obj, type, { pageTypeId, dailyNoteTypeId, today })) || type?.name;
      return { key: objectId, kind: 'object', objectId, title, type, meta, snippet };
    };
  }, [objects, objectTypes, pageTypeId, dailyNoteTypeId]);

  const title = q.trim();
  // The object on screen (a day's note when it exists): what "Export as Markdown" exports and "Version history" shows.
  const onScreen = useMemo(() => {
    if (currentTarget.kind === 'object') return objects.find((o) => o.id === currentTarget.objectId) ?? null;
    if (currentTarget.kind === 'day') return objects.find((o) => o.typeId === dailyNoteTypeId && o.title === currentTarget.date) ?? null;
    return null;
  }, [currentTarget, objects, dailyNoteTypeId]);
  const shown = canExport ? onScreen : null;
  // The open object (daily notes aside: they have no star), for its favorite action.
  const openObject = currentTarget.kind === 'object'
    ? objects.find((o) => o.id === currentTarget.objectId && o.typeId !== dailyNoteTypeId)
    : undefined;
  // By meaning comes in under the rows the words found, so the rows below it move: the selection moves with its row.
  const nearFrom = useRef(0);
  const near = useNearNotes(open && view === 'search' ? title : '', (found) => {
    const added = notListed(found, results).length;
    setActive((a) => (a >= nearFrom.current ? a + added : a));
  });
  const sections: Section[] = useMemo(() => {
    if (view === 'template' && picking) {
      const { type } = picking;
      return [{
        label: title ? `Create “${title}” from` : `New ${type.name} from`,
        entries: templateOptions(type.templates).map((option) => ({ key: option.id ?? 'blank', kind: 'template', type, option })),
      }];
    }
    if (view === 'create') {
      return [{ label: title ? `Create “${title}” as` : 'New object', entries: types.map((type) => ({ key: type.id, kind: 'type', type })) }];
    }
    if (view === 'ask') {
      if (askState.status !== 'answered') return [];
      if (askState.notes.length === 0) return [];
      return [{
        label: askState.backed ? 'From your notes' : 'Closest in your notes',
        entries: askState.notes.map((n) => ({ ...objectEntry(n.objectId, n.title), answer: { lines: n.lines, words: n.words } })),
      }];
    }
    const createEntry: Entry = { key: 'create', kind: 'create' };
    const exportEntry: Entry[] = shown && (!title || matchesExport(title)) ? [{ key: 'export', kind: 'export', objectId: shown.id, title: shown.title }] : [];
    const historyEntry: Entry[] = onScreen && (!title || matchesHistory(title)) ? [{ key: 'history', kind: 'history', objectId: onScreen.id, title: onScreen.title }] : [];
    const promisesEntry: Entry[] = onScreen && canAsk && findPromisesIn && (!title || matchesPromises(title)) ? [{ key: 'promises', kind: 'promises', objectId: onScreen.id, title: onScreen.title }] : [];
    const favorite: Entry[] = openObject
      ? [{ key: 'favorite', kind: 'favorite', objectId: openObject.id, title: openObject.title, starred: openObject.favoritePosition != null }]
      : [];
    const shortcutsEntry: Entry[] = onShowShortcuts && (!title || matchesShortcuts(title)) ? [{ key: 'shortcuts', kind: 'shortcuts' }] : [];
    const sidebarEntry: Entry[] = !isPhone() && (!title || matchesSidebar(title)) ? [{ key: 'sidebar', kind: 'sidebar' }] : [];
    const weekEntry: Entry[] = !title || matchesWeek(title) ? [{ key: 'week', kind: 'week', start: reviewableWeek(todayIso()) ?? weekOf(todayIso(), firstWeekday()) }] : [];
    if (!title) {
      const recent = objects
        // The object on screen aside: ↵ on the first row goes back to the one before it.
        .filter((o) => o.id !== onScreen?.id && types.some((t) => t.id === o.typeId))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, RECENT_COUNT)
        .map((o) => objectEntry(o.id, o.title));
      return [...(recent.length ? [{ label: 'Recent', entries: recent }] : []), { label: 'Actions', entries: [createEntry, ...favorite, ...exportEntry, ...historyEntry, ...promisesEntry, ...weekEntry, ...sidebarEntry, ...shortcutsEntry] }];
    }
    const hits = results.map((h) => objectEntry(h.objectId, h.title, titleMatches(h.title, title) ? undefined : h.snippet));
    const byMeaning = notListed(near, results).map((h) => ({ ...objectEntry(h.objectId, h.title, h.snippet), key: `near:${h.objectId}` }));
    const toEntry = (place: Place): Entry => ({ key: place.id, kind: 'place', place });
    const pages = pagesFor(title, todayIso()).map(toEntry);
    const lists = listsFor(title, tags, collectionDefs).map(toEntry);
    const settings = sectionsFor(title, { web, syncs }).map(toEntry);
    const asked = newOfType(title, types);
    const newOf: Entry[] = asked ? [{ key: 'newOf', kind: 'newOf', ...asked }] : [];
    const themeEntry: Entry[] = matchesTheme(title) ? [{ key: 'theme', kind: 'theme' }] : [];
    const askEntry: Entry[] = canAsk && questionWords(title).length > 0 ? [{ key: 'ask', kind: 'ask' }] : [];
    // Typed as a question, Ask leads: ↵ asks. Otherwise it waits under the other actions.
    const askFirst = askEntry.length > 0 && looksLikeQuestion(title);
    const fromTemplate = types
      .filter((type) => type.templates?.templates.length && matchesCommand(fromTemplateLabel(type), title))
      .map((type): Entry => ({ key: `from:${type.id}`, kind: 'fromTemplate', type }));
    return [
      ...(askFirst ? [{ label: 'Ask', entries: askEntry }] : []),
      ...(pages.length ? [{ label: 'Go to', entries: pages }] : []),
      ...(hits.length || !(pages.length || lists.length || byMeaning.length) ? [{ label: 'Objects', entries: hits, empty: catchingUp ? `No objects match “${title}” yet: search is still catching up with your notes` : `No objects match “${title}”` }] : []),
      ...(byMeaning.length ? [{ label: BY_MEANING, entries: byMeaning }] : []),
      ...(lists.length ? [{ label: 'Tags and collections', entries: lists }] : []),
      // Typed as a command ("fav", "star"…), the favorite action leads.
      { label: 'Actions', entries: [...newOf, ...themeEntry, ...weekEntry, ...sidebarEntry, ...shortcutsEntry, ...exportEntry, ...historyEntry, ...promisesEntry, ...(FAVORITE_QUERY.test(title) ? favorite : []), ...settings, createEntry, ...fromTemplate, { key: 'today', kind: 'today' }, { key: 'inbox', kind: 'inbox' }, ...(askFirst ? [] : askEntry)] },
    ];
  }, [view, title, types, objects, results, near, objectEntry, shown, onScreen, openObject, picking, onShowShortcuts, canAsk, askState, findPromisesIn, tags, collectionDefs, web, syncs, catchingUp]);
  const flat = sections.flatMap((s) => s.entries);
  useLayoutEffect(() => {
    // Where its rows would start: after Objects.
    const at = sections.findIndex((s) => s.label === 'Objects');
    nearFrom.current = sections.slice(0, at < 0 ? sections.findIndex((s) => s.label !== 'Ask' && s.label !== 'Go to') : at + 1).flatMap((s) => s.entries).length;
  }, [sections]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active, flat.length]);

  if (!open) return null;

  const go = (target: ViewTarget, newTab: boolean) => {
    if (newTab || mode === 'new-tab') openInNewTab(target);
    else openTarget(target);
  };

  function run(entry: Entry | undefined, newTab = false): void {
    if (!entry) return;
    const openMode: OpenMode = newTab ? 'new-tab' : mode;
    const leave = () => { movedOn.current = true; onClose(); };
    switch (entry.kind) {
      case 'object':
        go({ kind: 'object', objectId: entry.objectId }, newTab);
        // From an answer, the note opens at the line it came from.
        if (entry.answer?.lines.length) revealLine(entry.type?.id === dailyNoteTypeId ? `day:${entry.title}` : entry.objectId, entry.answer.lines[0]);
        leave();
        return;
      case 'place': go(entry.place.target, newTab); leave(); return;
      case 'theme': onClose(); toggleTheme(); return;
      case 'newOf':
        if (needsTemplateChoice(entry.type.templates)) { setQ(entry.title); startTemplateStep(entry.type, 'search'); return; }
        leave(); void create(entry.type.id, entry.title, openMode); return;
      case 'type':
        // The default template just applies unless there is a choice to make (needsTemplateChoice).
        if (needsTemplateChoice(entry.type.templates)) { startTemplateStep(entry.type, types.length === 1 ? 'search' : 'create'); return; }
        leave(); void create(entry.type.id, title, openMode); return;
      case 'template': leave(); void create(entry.type.id, title, openMode, entry.option.id); return;
      // The query was the command, not a title.
      case 'fromTemplate': setQ(''); startTemplateStep(entry.type, 'search'); return;
      case 'create':
        // One type to choose from: no type step to take.
        if (types.length === 1) run({ key: types[0].id, kind: 'type', type: types[0] }, newTab);
        else setView('create');
        return;
      case 'today': leave(); void captureToToday(title).then(() => go({ kind: 'day', date: todayIso() }, newTab)); return;
      case 'inbox': onClose(); void captureToInbox(title); return;
      case 'export': leave(); void exportObject(entry.objectId); return;
      case 'history': leave(); openVersionHistory(entry.objectId); return;
      case 'promises': leave(); void findPromisesIn?.(entry.objectId); return;
      case 'favorite': onClose(); void toggleFavorite(entry.objectId); return;
      // Plain close: focus goes back where it was, and the sheet returns it there when it closes.
      case 'shortcuts': onClose(); onShowShortcuts?.(); return;
      // After the close has given focus back: hiding moves it on if it was in the sidebar.
      case 'sidebar': onClose(); setTimeout(toggleSidebar); return;
      case 'week': go({ kind: 'week', start: entry.start }, newTab); leave(); return;
      case 'ask': setView('ask'); if (!askBlocked) asking.ask(title); return;
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    const n = Math.max(flat.length, 1);
    if (e.key === 'ArrowDown') setActive((a) => (a + 1) % n);
    else if (e.key === 'ArrowUp') setActive((a) => (a + n - 1) % n);
    // In Ask, ↵ on a changed question asks it, once the one asked is answered; on the one answered, it opens the chosen note.
    else if (e.key === 'Enter' && view === 'ask' && (title !== askedQuestion || flat.length === 0)) { if (!askBlocked && title && askState.status !== 'asking') asking.ask(title); }
    else if (e.key === 'Enter') run(flat[active], e.metaKey || e.ctrlKey);
    else return;
    e.preventDefault();
  }

  const label = (entry: Entry): ReactNode => {
    switch (entry.kind) {
      case 'object': return (
        <>
          <TypeIcon type={entry.type} />
          <span className="app-palette__t">{objectLabel(entry.title)}{entry.snippet ? <Snippet text={entry.snippet} query={title} /> : null}
            {entry.answer?.lines.map((line) => <Snippet key={line} text={line} query={entry.answer!.words.join(' ')} whole />)}</span>
          {entry.meta ? <span className="app-palette__ty">{entry.meta}</span> : null}
        </>
      );
      case 'place': return <><PlaceIcon place={entry.place} /><span className="app-palette__t">{entry.place.label}</span>{entry.place.meta ? <span className="app-palette__meta">{entry.place.meta}</span> : null}</>;
      case 'theme': return <><span className="app-palette__ic"><DsIcon name={theme === 'dark' ? 'Sun' : 'Moon'} /></span><span className="app-palette__t">Switch to {theme === 'dark' ? 'light' : 'dark'} theme</span></>;
      case 'newOf': return <><TypeIcon type={entry.type} /><span className="app-palette__t">New {entry.type.name}{entry.title ? <> &ldquo;{entry.title}&rdquo;</> : null}</span></>;
      case 'type': return <><TypeIcon type={entry.type} /><span className="app-palette__t">{entry.type.name}</span></>;
      case 'fromTemplate': return <><TypeIcon type={entry.type} /><span className="app-palette__t">{fromTemplateLabel(entry.type)}</span></>;
      case 'template': {
        const { option } = entry;
        // The title this template will give, when it shapes one ({{date}} – {{title}}).
        const pattern = entry.type.templates?.templates.find((t) => t.id === option.id)?.title;
        const preview = pattern ? templateTitle(pattern, title, templateVars('')) : '';
        const meta = [preview && `“${preview}”`, option.isDefault && 'Default'].filter(Boolean).join(' · ');
        return <><span className="app-palette__ic">{option.id ? <LayoutTemplate size={15} /> : <FileText size={15} />}</span><span className="app-palette__t">{option.name}</span>{meta ? <span className="app-palette__meta">{meta}</span> : null}</>;
      }
      case 'create': return <><span className="app-palette__ic"><Plus size={15} /></span><span className="app-palette__t">{title ? <>Create &ldquo;{title}&rdquo;</> : 'New object'}</span></>;
      case 'today': return <><span className="app-palette__ic"><CalendarPlus size={15} /></span><span className="app-palette__t">Capture to today: &ldquo;{title}&rdquo;</span></>;
      case 'inbox': return <><span className="app-palette__ic"><Inbox size={15} /></span><span className="app-palette__t">Capture to Inbox: &ldquo;{title}&rdquo;</span></>;
      case 'export': return <><span className="app-palette__ic"><FileDown size={15} /></span><span className="app-palette__t">Export &ldquo;{objectLabel(entry.title)}&rdquo; as Markdown…</span></>;
      case 'history': return <><span className="app-palette__ic"><History size={15} /></span><span className="app-palette__t">Version history of &ldquo;{objectLabel(entry.title)}&rdquo;</span></>;
      case 'promises': return <><span className="app-palette__ic"><Handshake size={15} /></span><span className="app-palette__t">Find promises in &ldquo;{objectLabel(entry.title)}&rdquo;</span></>;
      case 'sidebar': return <><span className="app-palette__ic"><DsIcon name="Panel" size={15} /></span><span className="app-palette__t">{sidebarHidden ? 'Show' : 'Hide'} sidebar</span><span className="app-palette__meta">{formatCombo(keysFor('sidebar'), isMac())}</span></>;
      case 'shortcuts': return <><span className="app-palette__ic"><Keyboard size={15} /></span><span className="app-palette__t">Keyboard shortcuts</span><span className="app-palette__meta">{formatCombo(keysFor('shortcuts'), isMac())}</span></>;
      case 'week': return <><span className="app-palette__ic"><CalendarRange size={15} /></span><span className="app-palette__t">Weekly review</span><span className="app-palette__meta">{weekTitle(entry.start).week}</span></>;
      case 'ask': return <><span className="app-palette__ic"><Sparkles size={15} /></span><span className="app-palette__t">Ask your notes: &ldquo;{title}&rdquo;</span></>;
      case 'favorite': {
        const name = <>&ldquo;{objectLabel(entry.title)}&rdquo;</>;
        return <><span className="app-palette__ic"><DsIcon name="Star" size={15} /></span><span className="app-palette__t">{entry.starred ? <>Remove {name} from favorites</> : <>Add {name} to favorites</>}</span></>;
      }
    }
  };

  const creating = view !== 'search';
  return (
    <Scrim instant onDismiss={onClose}>
      <div className="app-palette" role="dialog" aria-label="Command palette" ref={paletteRef}>
        <div className="app-palette__input">
          {creating
            ? <button type="button" className="app-palette__back" aria-label={view === 'template' && picking?.back === 'create' ? 'Back to types' : 'Back to search'} onClick={goBack}><ChevronLeft size={18} /></button>
            : <Search size={18} aria-hidden="true" />}
          {/* In the type step the field is the new object's title. */}
          <input ref={inputRef} aria-label={view === 'ask' ? 'Question' : creating ? 'Title' : 'Search everything'} placeholder={view === 'ask' ? 'Ask your notes…' : creating ? 'Untitled' : 'Search, go to or create…'}
            value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} />
          {canAsk && (view === 'search' || view === 'ask') && (
            <IconButton size="sm" label="Ask by voice" shortcut={shortcutLabel('dictate')} active={listening} aria-pressed={listening} className="app-palette__voice" onClick={dictateQuestion}>
              <AudioLines />
            </IconButton>
          )}
        </div>
        {isPhone() ? <button type="button" className="app-palette__cancel" onClick={onClose}>Cancel</button> : null}
        <div className="app-palette__card">
        {view === 'ask' && <AskAnswer state={askState} blocked={askBlocked} />}
        <div className="app-palette__list" role="listbox" aria-label={view === 'ask' ? 'Notes' : view === 'template' ? 'Template' : creating ? 'Type' : 'Results'} ref={listRef}>
          {sections.map((sec) => (
            <div key={sec.label} role="group" aria-label={sec.label}>
              <div className="app-palette__sec">{sec.label}</div>
              {sec.entries.length === 0 && sec.empty ? <EmptyState className="app-palette__empty" role="status" icon={<Search />} title={sec.empty} /> : null}
              {sec.entries.map((entry) => {
                const i = flat.indexOf(entry);
                return (
                  <button key={entry.key} type="button" role="option" aria-selected={i === active} className="app-palette__row" tabIndex={-1}
                    onMouseMove={() => setActive(i)} onClick={(e) => run(entry, e.metaKey || e.ctrlKey)}>
                    {label(entry)}
                    <span className="app-palette__hint" aria-hidden="true">{entry.kind === 'favorite' && entry.starred ? 'Unstar' : HINT[entry.kind]} ↵</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="app-palette__foot" aria-hidden="true">
          <span className="h"><Kbd size="sm">↑</Kbd><Kbd size="sm">↓</Kbd> choose</span>
          <span className="h"><Kbd size="sm">↵</Kbd> {view === 'ask' ? 'ask, or open a note' : creating ? 'create' : 'open'}</span>
          <span className="h"><Kbd size="sm">{formatCombo('Mod+Enter', isMac())}</Kbd> new tab</span>
          <span className="h"><Kbd size="sm">esc</Kbd> {creating ? 'back' : 'close'}</span>
        </div>
        </div>
      </div>
    </Scrim>
  );
}
