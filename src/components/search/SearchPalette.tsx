import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav, useLayout } from '../../stores/NavContext';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import { todayIso } from '../../lib/date/day';
import { CalendarPlus, FileDown } from 'lucide-react';
import { Search, Plus, Inbox, ChevronLeft } from '../../lib/icons/ui';
import { DsIcon } from '../../lib/icons/DsIcon';
import { objectLabel } from '../../lib/objectLabel';
import type { ObjectType } from '../../types/domain';
import { useCreateObject, type OpenMode } from './useCreateObject';
import { useExportObject } from '../export/useExportObject';
import { useIsWebBuild } from '../../stores/syncController';

export type PaletteView = 'search' | 'create';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 'new-tab' opens what is chosen in a new tab ([+]/⌘T); 'replace' reuses the active tab (⌘K). ⌘↵ always opens a new tab. */
  mode?: OpenMode;
  /** 'create' opens straight on the type step (sidebar +, ⌘N). */
  view?: PaletteView;
}

type Entry =
  | { key: string; kind: 'object'; objectId: string; title: string; type?: ObjectType }
  | { key: string; kind: 'create' | 'today' | 'inbox' }
  | { key: string; kind: 'export'; objectId: string; title: string }
  /** Stars or unstars the open object (#28). */
  | { key: string; kind: 'favorite'; objectId: string; title: string; starred: boolean }
  | { key: string; kind: 'type'; type: ObjectType };

interface Section { label: string; entries: Entry[]; empty?: string }

const RECENT_COUNT = 6;
/** A search that asks for the favorite action rather than an object. */
const FAVORITE_QUERY = /^(fav|star|unstar)/i;
/** What Enter does on the chosen row, shown on it (the launcher's hint pill). */
const HINT: Record<Entry['kind'], string> = { object: 'Open', type: 'Create', create: 'Create', today: 'Capture', inbox: 'Capture', export: 'Export', favorite: 'Star' };

/** Words that find "Export as Markdown": each typed word must start one of them. */
const EXPORT_WORDS = ['export', 'as', 'markdown', 'md'];
const matchesExport = (q: string): boolean => {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => EXPORT_WORDS.some((e) => e.startsWith(w)));
};

function Kbd({ children }: { children: string }) {
  return <kbd className="k-kbd">{children}</kbd>;
}

function TypeIcon({ type }: { type?: ObjectType }) {
  const c = asTypeColor(type?.color);
  return <span className="app-palette__ic" style={c ? { color: `var(--type-${c}-solid)`, background: `var(--type-${c}-soft)` } : undefined}>{resolveTypeIcon(type?.icon)}</span>;
}

export function SearchPalette({ open, onClose, mode = 'replace', view: initialView = 'search' }: Props) {
  const results = useWorkspaceSelector((s) => s.searchResults);
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const runSearch = useWorkspaceSelector((s) => s.runSearch);
  const captureToToday = useWorkspaceSelector((s) => s.captureToToday);
  const captureToInbox = useWorkspaceSelector((s) => s.captureToInbox);
  const toggleFavorite = useWorkspaceSelector((s) => s.toggleFavorite);
  const { openTarget, currentTarget } = useNav();
  const { openInNewTab } = useLayout();
  const { types, create } = useCreateObject();
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const exportObject = useExportObject();
  const canExport = !useIsWebBuild();
  const [q, setQ] = useState('');
  const [view, setView] = useState<PaletteView>(initialView);
  const [active, setActive] = useState(0);
  const paletteRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Esc steps back from the type step before it closes the palette.
  // Opening or creating something moves the person on: focus must not spring back to
  // (and ring) whatever sidebar item or button was focused before the palette.
  const movedOn = useRef(false);
  useEffect(() => { if (open) movedOn.current = false; }, [open]);
  useFocusTrap(paletteRef, {
    onEscape: () => (view === 'create' ? setView('search') : onClose()),
    active: open,
    restoreFocus: () => !movedOn.current,
  });
  // The field owns focus in both steps (the trap would pick the back button); runs after the trap's own focus.
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open, view]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- start fresh each time the palette opens
  useEffect(() => { if (open) { setQ(''); setView(initialView); void runSearch(''); } }, [open, initialView, runSearch]);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => void runSearch(q), 120);
    return () => clearTimeout(id);
  }, [q, open, runSearch]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new list starts at its first row
  useEffect(() => setActive(0), [q, view]);

  const typeOf = useMemo(() => {
    const byId = new Map(objectTypes.map((t) => [t.id, t]));
    const objType = new Map(objects.map((o) => [o.id, byId.get(o.typeId)]));
    return (objectId: string) => objType.get(objectId);
  }, [objects, objectTypes]);

  const title = q.trim();
  // The object on screen (a day's note when it exists): what "Export as Markdown" exports.
  const shown = useMemo(() => {
    if (!canExport) return null;
    if (currentTarget.kind === 'object') return objects.find((o) => o.id === currentTarget.objectId) ?? null;
    if (currentTarget.kind === 'day') return objects.find((o) => o.typeId === dailyNoteTypeId && o.title === currentTarget.date) ?? null;
    return null;
  }, [canExport, currentTarget, objects, dailyNoteTypeId]);
  // The open object (daily notes aside: they have no star), for its favorite action.
  const openObject = currentTarget.kind === 'object'
    ? objects.find((o) => o.id === currentTarget.objectId && o.typeId !== dailyNoteTypeId)
    : undefined;
  const sections: Section[] = useMemo(() => {
    if (view === 'create') {
      return [{ label: title ? `Create “${title}” as` : 'New object', entries: types.map((type) => ({ key: type.id, kind: 'type', type })) }];
    }
    const createEntry: Entry = { key: 'create', kind: 'create' };
    const exportEntry: Entry[] = shown && (!title || matchesExport(title)) ? [{ key: 'export', kind: 'export', objectId: shown.id, title: shown.title }] : [];
    const favorite: Entry[] = openObject
      ? [{ key: 'favorite', kind: 'favorite', objectId: openObject.id, title: openObject.title, starred: openObject.favoritePosition != null }]
      : [];
    if (!title) {
      const recent = objects
        .filter((o) => types.some((t) => t.id === o.typeId))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, RECENT_COUNT)
        .map((o): Entry => ({ key: o.id, kind: 'object', objectId: o.id, title: o.title, type: typeOf(o.id) }));
      return [...(recent.length ? [{ label: 'Recent', entries: recent }] : []), { label: 'Actions', entries: [createEntry, ...favorite, ...exportEntry] }];
    }
    const hits = results.map((h): Entry => ({ key: h.objectId, kind: 'object', objectId: h.objectId, title: h.title, type: typeOf(h.objectId) }));
    return [
      { label: 'Objects', entries: hits, empty: `No objects match “${title}”` },
      // Typed as a command ("fav", "star"…), the favorite action leads.
      { label: 'Actions', entries: [...exportEntry, ...(FAVORITE_QUERY.test(title) ? favorite : []), createEntry, { key: 'today', kind: 'today' }, { key: 'inbox', kind: 'inbox' }] },
    ];
  }, [view, title, types, objects, results, typeOf, shown, openObject]);
  const flat = sections.flatMap((s) => s.entries);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active, flat.length]);

  if (!open) return null;

  const go = (target: { kind: 'object'; objectId: string } | { kind: 'day'; date: string }, newTab: boolean) => {
    if (newTab || mode === 'new-tab') openInNewTab(target);
    else openTarget(target);
  };

  function run(entry: Entry | undefined, newTab = false): void {
    if (!entry) return;
    const openMode: OpenMode = newTab ? 'new-tab' : mode;
    const leave = () => { movedOn.current = true; onClose(); };
    switch (entry.kind) {
      case 'object': go({ kind: 'object', objectId: entry.objectId }, newTab); leave(); return;
      case 'type': leave(); void create(entry.type.id, title, openMode); return;
      case 'create':
        // One type to choose from: no step to take.
        if (types.length === 1) { leave(); void create(types[0].id, title, openMode); } else setView('create');
        return;
      case 'today': leave(); void captureToToday(title).then(() => go({ kind: 'day', date: todayIso() }, newTab)); return;
      case 'inbox': onClose(); void captureToInbox(title); return;
      case 'export': leave(); void exportObject(entry.objectId); return;
      case 'favorite': onClose(); void toggleFavorite(entry.objectId); return;
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    const n = Math.max(flat.length, 1);
    if (e.key === 'ArrowDown') setActive((a) => (a + 1) % n);
    else if (e.key === 'ArrowUp') setActive((a) => (a + n - 1) % n);
    else if (e.key === 'Enter') run(flat[active], e.metaKey || e.ctrlKey);
    else return;
    e.preventDefault();
  }

  const label = (entry: Entry): ReactNode => {
    switch (entry.kind) {
      case 'object': return <><TypeIcon type={entry.type} /><span className="app-palette__t">{objectLabel(entry.title)}</span>{entry.type ? <span className="app-palette__ty">{entry.type.name}</span> : null}</>;
      case 'type': return <><TypeIcon type={entry.type} /><span className="app-palette__t">{entry.type.name}</span></>;
      case 'create': return <><span className="app-palette__ic"><Plus size={15} /></span><span className="app-palette__t">{title ? <>Create &ldquo;{title}&rdquo;</> : 'New object'}</span></>;
      case 'today': return <><span className="app-palette__ic"><CalendarPlus size={15} /></span><span className="app-palette__t">Capture to today: &ldquo;{title}&rdquo;</span></>;
      case 'inbox': return <><span className="app-palette__ic"><Inbox size={15} /></span><span className="app-palette__t">Capture to Inbox: &ldquo;{title}&rdquo;</span></>;
      case 'export': return <><span className="app-palette__ic"><FileDown size={15} /></span><span className="app-palette__t">Export &ldquo;{objectLabel(entry.title)}&rdquo; as Markdown…</span></>;
      case 'favorite': {
        const name = <>&ldquo;{objectLabel(entry.title)}&rdquo;</>;
        return <><span className="app-palette__ic"><DsIcon name="Star" size={15} /></span><span className="app-palette__t">{entry.starred ? <>Remove {name} from favorites</> : <>Add {name} to favorites</>}</span></>;
      }
    }
  };

  const creating = view === 'create';
  return (
    <div className="app-overlay" onClick={onClose}>
      <div className="app-palette" role="dialog" aria-label="Command palette" ref={paletteRef} onClick={(e) => e.stopPropagation()}>
        <div className="app-palette__input">
          {creating
            ? <button type="button" className="app-palette__back" aria-label="Back to search" onClick={() => setView('search')}><ChevronLeft size={18} /></button>
            : <Search size={18} aria-hidden="true" />}
          {/* In the type step the field is the new object's title. */}
          <input ref={inputRef} aria-label={creating ? 'Title' : 'Search everything'} placeholder={creating ? 'Untitled' : 'Search or create…'}
            value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} />
        </div>
        <div className="app-palette__card">
        <div className="app-palette__list" role="listbox" aria-label={creating ? 'Type' : 'Results'} ref={listRef}>
          {sections.map((sec) => (
            <div key={sec.label} role="group" aria-label={sec.label}>
              <div className="app-palette__sec">{sec.label}</div>
              {sec.entries.length === 0 && sec.empty ? <div className="app-palette__empty">{sec.empty}</div> : null}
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
          <span className="h"><Kbd>↑</Kbd><Kbd>↓</Kbd> choose</span>
          <span className="h"><Kbd>↵</Kbd> {creating ? 'create' : 'open'}</span>
          <span className="h"><Kbd>⌘↵</Kbd> new tab</span>
          <span className="h"><Kbd>esc</Kbd> {creating ? 'back' : 'close'}</span>
        </div>
        </div>
      </div>
    </div>
  );
}
