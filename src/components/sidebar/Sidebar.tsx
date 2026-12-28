import { useRef } from 'react';
import { DayGlyph } from '../../lib/icons/DayGlyph';
import { useToday } from '../../hooks/useToday';
import { useTheme } from '../../hooks/useTheme';
import { useSidebarWidth } from '../../hooks/useSidebarWidth';
import { SidebarResizer } from './SidebarResizer';
import { setSidebarHidden, useSidebarHidden } from '../../hooks/useSidebarHidden';
import { useSidebarPeek } from './useSidebarPeek';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { SidebarLists } from './SidebarLists';
import { RecordingRow } from './RecordingRow';
import { useRowNav } from './useRowNav';
import { IconButton } from '../ui/IconButton';
import { SidebarItem } from '../ui/SidebarItem';
import { DsIcon } from '../../lib/icons/DsIcon';
import { useKeymap } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';
import { todayTaskCount } from '../../lib/tasks/count';
import { useListenSelector } from '../../stores/ListenContext';
import { needsSetup } from '../../stores/useListenStore';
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

export function Sidebar({ onOpenSearch, onNewObject }: Props) {
  const objects = useWorkspaceSelector((s) => s.objects);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const inboxObjects = useWorkspaceSelector((s) => s.inboxObjects);
  const trashCount = useWorkspaceSelector((s) => s.trash.length);
  const { currentTarget, openTarget } = useNav();
  const { theme, toggle } = useTheme();
  // Something recording needs is missing: Settings says so before the person reaches a meeting.
  const setup = useListenSelector(needsSetup);
  const nav = useRowNav();
  const { width, setWidth } = useSidebarWidth();
  useKeymap(); // the search hint follows Settings › Keyboard
  const hidden = useSidebarHidden();
  const navRef = useRef<HTMLElement>(null);
  const { peek, edge } = useSidebarPeek(hidden, width, navRef, currentTarget);
  // Hidden, it waits just off the window's left edge; a peek slides it back over the page.
  const place = { width, marginLeft: hidden ? -width : undefined, translate: peek ? `${width}px` : undefined };
  const state = hidden ? (peek ? ' is-hidden is-peek' : ' is-hidden') : '';

  const today = useToday();
  // Any day's note, by its date or as the object it is.
  const onDaily = currentTarget.kind === 'day'
    || (currentTarget.kind === 'object' && objects.some((o) => o.id === currentTarget.objectId && o.typeId === dailyNoteTypeId));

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
        <RecordingRow />
        <SidebarItem icon={<DsIcon name="Home" />} label="Home" active={currentTarget.kind === 'home'} {...nav({ kind: 'home' })} />
        <SidebarItem icon={<DayGlyph day={Number(today.slice(8))} />} label="Daily note" active={onDaily} {...nav({ kind: 'day', date: today })} />
        <SidebarItem icon={<DsIcon name="Calendar" />} label="Calendar" active={currentTarget.kind === 'calendar'} {...nav({ kind: 'calendar' })} />
        <InboxRow count={inboxObjects.length || undefined} active={currentTarget.kind === 'inbox'} {...nav({ kind: 'inbox' })} />
        <SidebarItem icon={<DsIcon name="CheckSq" />} color="green" label="Tasks" count={todayTaskCount(tasks, today) || undefined} active={currentTarget.kind === 'tasks'} {...nav({ kind: 'tasks' })} />
      </div>

      {/* Only the lists scroll: the workspace, search, main views and Settings stay put. */}
      <div className="app-sidebar__scroll">
        <SidebarLists onNewObject={onNewObject} />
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
    </>
  );
}
