import React, { Fragment } from 'react';
import { pluralLabel } from '../../lib/objectLabel';
import { useTheme } from '../../hooks/useTheme';
import { useCollapsedTypes } from '../../hooks/useCollapsedTypes';
import { Collapse } from '../ui/Collapse';
import { useSidebarWidth } from '../../hooks/useSidebarWidth';
import { SidebarResizer } from './SidebarResizer';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useDeleteCollection } from '../collection/useDeleteCollection';
import { useNav, useLayout } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { todayIso } from '../../lib/date/day';
import { ObjectListItem } from './ObjectListItem';
import { FavoritesSection, FAVORITES_SECTION } from './FavoritesSection';
import { IconButton } from '../ui/IconButton';
import { MoreMenu } from '../ui/MoreMenu';
import { SquareArrowOutUpRight } from 'lucide-react';
import { SidebarItem } from '../ui/SidebarItem';
import { AppLogo } from '../ui/AppLogo';
import { DsIcon } from '../../lib/icons/DsIcon';
import { useKeymap } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { openTaskCount } from '../../lib/tasks/count';
import { useListenSelector } from '../../stores/ListenContext';
import { needsSetup } from '../../stores/useListenStore';
import { useNow } from '../home/useNow';
import { formatDuration } from '../../lib/media/media';
import { SyncIndicator } from './SyncIndicator';
import { useIsWebBuild } from '../../stores/syncController';
import { UpdateRow } from './UpdateRow';
import { isTauri } from '@tauri-apps/api/core';
import { Kbd } from '../ui/Kbd';


interface Props {
  onOpenSearch?: () => void;
  /** Starts the new-object flow (type step in the palette, or straight in when only one type exists). */
  onNewObject?: () => void;
}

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
  const web = useIsWebBuild();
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

  const nonDailyTypes = objectTypes.filter((t) => t.id !== dailyNoteTypeId);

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
    <nav aria-label="Objects" className="app-sidebar" style={{ width }}>
      <div className="app-titlebar" data-tauri-drag-region aria-hidden="true" />
      <header className="app-ws">
        <AppLogo className="app-ws__logo" />
        <span className="app-ws__meta">
          <span className="app-ws__name">Annoto</span>
          <span className="app-ws__sub">{web ? 'Web app' : 'Local workspace'}</span>
        </span>
        <IconButton label="Switch theme" onClick={() => toggle()}>
          {theme === 'dark' ? <DsIcon name="Sun" /> : <DsIcon name="Moon" />}
        </IconButton>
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
        <SidebarItem icon={<DsIcon name="Calendar" />} label="Daily note" {...nav({ kind: 'day', date: todayIso() })} />
        <SidebarItem icon={<DsIcon name="Calendar" />} label="Calendar" active={currentTarget.kind === 'calendar'} {...nav({ kind: 'calendar' })} />
        <SidebarItem icon={<DsIcon name="Inbox" />} label="Inbox" count={inboxObjects.length || undefined} active={currentTarget.kind === 'inbox'} {...nav({ kind: 'inbox' })} />
        <SidebarItem icon={<DsIcon name="CheckSq" />} color="green" label="Tasks" count={openTaskCount(tasks) || undefined} active={currentTarget.kind === 'tasks'} {...nav({ kind: 'tasks' })} />
      </div>

      {/* Only the lists scroll: the workspace, search, main views and Settings stay put. */}
      <div className="app-sidebar__scroll">
        <FavoritesSection expanded={isExpanded(FAVORITES_SECTION)} onToggle={() => toggleType(FAVORITES_SECTION)} nav={nav} />
        <div className="app-section">
          <div className="app-section__head">
            <span>Objects</span>
            <IconButton label="New object" size="sm" onClick={() => onNewObject?.()}><DsIcon name="Plus" size={15} /></IconButton>
          </div>
          {nonDailyTypes.map((t) => {
            const objs = objects.filter((o) => o.typeId === t.id && !o.inbox); // captures live in the Inbox until filed
            return (
              <Fragment key={t.id}>
                <SidebarItem
                  icon={resolveTypeIcon(t.icon)}
                  color={asTypeColor(t.color)}
                  label={pluralLabel(t.name)}
                  count={objs.length}
                  collapsible
                  expanded={isExpanded(t.id)}
                  onToggle={() => toggleType(t.id)}
                  onClick={() => toggleType(t.id)}
                />
                <Collapse open={isExpanded(t.id)}>
                  {objs.map((o) => (
                    <ObjectListItem
                      key={o.id}
                      object={o}
                      active={currentTarget.kind === 'object' && currentTarget.objectId === o.id}
                      level={1}
                      onSelect={(id) => openTarget({ kind: 'object', objectId: id })}
                    />
                  ))}
                </Collapse>
              </Fragment>
            );
          })}
        </div>

        {tags.length > 0 && (
          <div className="app-section sidebar-tags">
            <div className="app-section__head"><span>Tags</span></div>
            {tags.map((t) => (
              <SidebarItem key={t.id} icon={<DsIcon name="Hash" />} color={asTypeColor(t.color)} label={t.name} {...nav({ kind: 'tag', tagId: t.id })} />
            ))}
          </div>
        )}

        <div className="app-section sidebar-collections">
          <div className="app-section__head">
            <span>Collections</span>
            <IconButton label="New collection" size="sm" onClick={newCollection}><DsIcon name="Plus" size={15} /></IconButton>
          </div>
          {userCollections.map((d) => (
            <div key={d.id} className="sidebar-row">
              <SidebarItem
                icon={d.icon ? resolveTypeIcon(d.icon) : <DsIcon name="Grid" />}
                color={asTypeColor(d.color)}
                label={d.name}
                active={currentTarget.kind === 'collection' && currentTarget.collectionId === d.id}
                {...nav({ kind: 'collection', collectionId: d.id })}
              />
              <MoreMenu size="sm" label={`More for ${d.name}`} items={[
                { id: 'new-tab', label: 'Open in new tab', icon: <SquareArrowOutUpRight />, onSelect: () => openInNewTab({ kind: 'collection', collectionId: d.id }) },
                { id: 'delete', label: 'Delete collection', icon: <DsIcon name="Trash" />, danger: true, separated: true, onSelect: () => removeCollection(d.id) },
              ]} />
            </div>
          ))}
        </div>

      </div>

      <footer className="app-foot">
        {isTauri() && <UpdateRow />}
        {trashCount > 0 && (
          <SidebarItem icon={<DsIcon name="Trash" />} label="Trash" count={trashCount} active={currentTarget.kind === 'trash'} {...nav({ kind: 'trash' })} />
        )}
        <SyncIndicator onOpen={() => openTarget({ kind: 'settings', section: 'sync' })} />
        <SidebarItem icon={<DsIcon name="Settings" />} label="Settings" dot={setup} active={currentTarget.kind === 'settings'} {...nav({ kind: 'settings' })} />
      </footer>
    </nav>
    <SidebarResizer width={width} onResize={setWidth} />
    </>
  );
}
