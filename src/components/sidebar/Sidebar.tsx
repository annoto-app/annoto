import React, { useMemo, useRef } from 'react';
import type { AnnotoObject } from '../../types/domain';
import { DayGlyph } from '../../lib/icons/DayGlyph';
import { useToday } from '../../hooks/useToday';
import { useTheme } from '../../hooks/useTheme';
import { useCollapsedTypes } from '../../hooks/useCollapsedTypes';
import { useSidebarWidth } from '../../hooks/useSidebarWidth';
import { SidebarResizer } from './SidebarResizer';
import { setSidebarHidden, useSidebarHidden } from '../../hooks/useSidebarHidden';
import { useSidebarPeek } from './useSidebarPeek';
import { DrawerScrim } from './DrawerScrim';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useDeleteCollection } from '../collection/useDeleteCollection';
import { useNav, useLayout } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { TypeSection } from './TypeSection';
import { FavoritesSection, FAVORITES_SECTION } from './FavoritesSection';
import { IconButton } from '../ui/IconButton';
import { SidebarRow } from './SidebarRow';
import { SquareArrowOutUpRight } from 'lucide-react';
import { SidebarItem } from '../ui/SidebarItem';
import { DsIcon } from '../../lib/icons/DsIcon';
import { useKeymap } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { todayTaskCount } from '../../lib/tasks/count';
import { useListenSelector } from '../../stores/ListenContext';
import { needsSetup } from '../../stores/useListenStore';
import { useNow } from '../home/useNow';
import { formatDuration } from '../../lib/media/media';
import { WorkspaceStatus } from './WorkspaceStatus';
import { UpdateRow } from './UpdateRow';
import { UpdateBar } from '../updates/UpdateBar';
import { InboxRow } from './InboxRow';
import { isTauri } from '@tauri-apps/api/core';
import { Kbd } from '../ui/Kbd';


interface Props {
  onOpenSearch?: () => void;
  /** Starts the new-object flow (type step in the palette, or straight in when only one type exists). */
  onNewObject?: () => void;
}

const NONE: AnnotoObject[] = [];

/** The running recording, with how long it has run; re-renders only itself, once a second. */
function RecordingRow({ title, since, onOpen }: { title: string | null; since: string | null; onOpen: () => void }) {
  const now = useNow(1000);
  const elapsed = since ? formatDuration((now.getTime() - Date.parse(since)) / 1000) : undefined;
  return <SidebarItem icon={<span className="rec__dot" aria-hidden="true" />} label={`Recording · ${title || 'Meeting'}`} count={elapsed} onClick={onOpen} />;
}

export function Sidebar({ onOpenSearch, onNewObject }: Props) {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const tags = useWorkspaceSelector((s) => s.tags);
  const collectionDefs = useWorkspaceSelector((s) => s.collectionDefs);
  const createCollectionDef = useWorkspaceSelector((s) => s.createCollectionDef);
  const deleteCollection = useDeleteCollection();
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const inboxObjects = useWorkspaceSelector((s) => s.inboxObjects);
  const trashCount = useWorkspaceSelector((s) => s.trash.length);
  const { currentTarget, openTarget } = useNav();
  const { openInNewTab } = useLayout();
  const { theme, toggle } = useTheme();
  // Something recording needs is missing: Settings says so before the person reaches a meeting.
  const setup = useListenSelector(needsSetup);
  // A recording runs from any view: its sign stays here until it stops (meeting recording spec §4.2).
  const recordingId = useListenSelector((s) => (s.status === 'idle' ? null : s.noteId));
  const recordingTitle = useListenSelector((s) => s.noteTitle);
  const recordingSince = useListenSelector((s) => s.startedAt);

  // Plain click navigates in the active tab; Cmd/Ctrl/middle-click opens a new tab.
  function nav(target: ViewTarget) {
    return {
      onClick: (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey) openInNewTab(target);
        else openTarget(target);
      },
      onAuxClick: (e: React.MouseEvent) => {
        if (e.button === 1) { e.preventDefault(); openInNewTab(target); }
      },
    };
  }
  // Per-type expand/collapse, persisted across reloads (localStorage).
  const { isExpanded, toggle: toggleType } = useCollapsedTypes();
  const { width, setWidth } = useSidebarWidth();
  useKeymap(); // the search hint follows Settings › Keyboard
  const hidden = useSidebarHidden();
  const navRef = useRef<HTMLElement>(null);
  const { peek, edge } = useSidebarPeek(hidden, width, navRef, currentTarget);
  // Hidden, it waits just off the window's left edge; a peek slides it back over the page.
  const place = { width, marginLeft: hidden ? -width : undefined, translate: peek ? `${width}px` : undefined };
  const state = hidden ? (peek ? ' is-hidden is-peek' : ' is-hidden') : '';

  const nonDailyTypes = objectTypes.filter((t) => t.id !== dailyNoteTypeId);
  const byType = useMemo(() => {
    const groups = new Map<string, AnnotoObject[]>();
    for (const o of objects) {
      if (o.inbox) continue; // captures live in the Inbox until filed
      const group = groups.get(o.typeId);
      if (group) group.push(o); // ponytail: the map is built here, pushing keeps thousands of notes linear
      else groups.set(o.typeId, [o]);
    }
    return groups;
  }, [objects]);
  const today = useToday();
  // Any day's note, by its date or as the object it is.
  const onDaily = currentTarget.kind === 'day'
    || (currentTarget.kind === 'object' && objects.some((o) => o.id === currentTarget.objectId && o.typeId === dailyNoteTypeId));

  // collectionDefs (via listAll) already excludes owner-scoped contextual defs; drop the builtins.
  const userCollections = collectionDefs.filter((d) => d.id !== 'inbox' && d.id !== 'tasks');
  const newCollection = () =>
    void createCollectionDef().then((id) => { if (id) openTarget({ kind: 'collection', collectionId: id }); });
  const removeCollection = (id: string) => {
    const wasOpen = currentTarget.kind === 'collection' && currentTarget.collectionId === id;
    // Undo opens it again when it was open.
    void deleteCollection(id, wasOpen ? (back) => openTarget({ kind: 'collection', collectionId: back }) : undefined);
    // Leaving the open collection on-screen after its def is gone would render a dead route.
    if (wasOpen) openTarget({ kind: 'home' });
  };

  return (
    <>
    <nav ref={navRef} aria-label="Objects" className={`app-sidebar${state}`} style={place} inert={hidden && !peek}>
      <div className="app-titlebar" data-tauri-drag-region aria-hidden="true" />
      <header className="app-ws">
        <WorkspaceStatus onSettings={() => openTarget({ kind: 'settings', section: 'sync' })} />
        <IconButton label="Switch theme" onClick={() => toggle()}>
          {theme === 'dark' ? <DsIcon name="Sun" /> : <DsIcon name="Moon" />}
        </IconButton>
        <UpdateBar />
      </header>

      <button type="button" className="app-search" onClick={() => onOpenSearch?.()}>
        <DsIcon name="Search" size={15} />
        <span>Search everything…</span>
        <Kbd>{shortcutLabel('search')}</Kbd>
      </button>

      <div className="app-nav">
        {recordingId ? (
          <RecordingRow title={recordingTitle} since={recordingSince} onOpen={() => openTarget({ kind: 'object', objectId: recordingId })} />
        ) : null}
        <SidebarItem icon={<DsIcon name="Home" />} label="Home" active={currentTarget.kind === 'home'} {...nav({ kind: 'home' })} />
        <SidebarItem icon={<DayGlyph day={Number(today.slice(8))} />} label="Daily note" active={onDaily} {...nav({ kind: 'day', date: today })} />
        <SidebarItem icon={<DsIcon name="Calendar" />} label="Calendar" active={currentTarget.kind === 'calendar'} {...nav({ kind: 'calendar' })} />
        <InboxRow count={inboxObjects.length || undefined} active={currentTarget.kind === 'inbox'} {...nav({ kind: 'inbox' })} />
        <SidebarItem icon={<DsIcon name="CheckSq" />} color="green" label="Tasks" count={todayTaskCount(tasks, today) || undefined} active={currentTarget.kind === 'tasks'} {...nav({ kind: 'tasks' })} />
      </div>

      {/* Only the lists scroll: the workspace, search, main views and Settings stay put. */}
      <div className="app-sidebar__scroll">
        <FavoritesSection expanded={isExpanded(FAVORITES_SECTION)} onToggle={() => toggleType(FAVORITES_SECTION)} nav={nav} />
        <div className="app-section">
          <div className="app-section__head">
            <span>Objects</span>
            <IconButton label="New object" size="sm" onClick={() => onNewObject?.()}><DsIcon name="Plus" size={15} /></IconButton>
          </div>
          {nonDailyTypes.map((t) => (
            <TypeSection key={t.id} type={t} objects={byType.get(t.id) ?? NONE} expanded={isExpanded(t.id)} onToggle={() => toggleType(t.id)} />
          ))}
        </div>

        {tags.length > 0 && (
          <div className="app-section sidebar-tags">
            <div className="app-section__head"><span>Tags</span></div>
            {tags.map((t) => (
              <SidebarItem key={t.id} icon={<DsIcon name="Hash" />} color={asTypeColor(t.color)} label={t.name} active={currentTarget.kind === 'tag' && currentTarget.tagId === t.id} {...nav({ kind: 'tag', tagId: t.id })} />
            ))}
          </div>
        )}

        <div className="app-section sidebar-collections">
          <div className="app-section__head">
            <span>Collections</span>
            <IconButton label="New collection" size="sm" onClick={newCollection}><DsIcon name="Plus" size={15} /></IconButton>
          </div>
          {userCollections.map((d) => (
            <SidebarRow key={d.id} menuLabel={`More for ${d.name}`} items={[
              { id: 'new-tab', label: 'Open in new tab', icon: <SquareArrowOutUpRight />, onSelect: () => openInNewTab({ kind: 'collection', collectionId: d.id }) },
              { id: 'delete', label: 'Delete collection', icon: <DsIcon name="Trash" />, danger: true, separated: true, onSelect: () => removeCollection(d.id) },
            ]}>
              <SidebarItem
                icon={d.icon ? resolveTypeIcon(d.icon) : <DsIcon name="Grid" />}
                color={asTypeColor(d.color)}
                label={d.name}
                active={currentTarget.kind === 'collection' && currentTarget.collectionId === d.id}
                {...nav({ kind: 'collection', collectionId: d.id })}
              />
            </SidebarRow>
          ))}
        </div>

      </div>

      <footer className="app-foot">
        {isTauri() && <UpdateRow />}
        {trashCount > 0 && (
          <SidebarItem icon={<DsIcon name="Trash" />} label="Trash" count={trashCount} active={currentTarget.kind === 'trash'} {...nav({ kind: 'trash' })} />
        )}
        <SidebarItem icon={<DsIcon name="Settings" />} label="Settings" dot={setup} active={currentTarget.kind === 'settings'} {...nav({ kind: 'settings' })} />
      </footer>
    </nav>
    <SidebarResizer width={width} onResize={setWidth} hidden={hidden} onHide={setSidebarHidden} />
    {hidden && !peek ? <div className="app-edge" aria-hidden="true" {...edge} /> : null}
    <DrawerScrim page={currentTarget} />
    </>
  );
}
