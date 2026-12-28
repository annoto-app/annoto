import type { ReactElement } from 'react';
import { useTheme } from '../../hooks/useTheme';
import { DsIcon } from '../../lib/icons/DsIcon';
import { useListenSelector } from '../../stores/ListenContext';
import { useNav } from '../../stores/NavContext';
import { needsSetup } from '../../stores/useListenStore';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { ViewShell } from '../shell/ViewShell';
import { RecordingRow } from '../sidebar/RecordingRow';
import { SidebarLists } from '../sidebar/SidebarLists';
import { useRowNav } from '../sidebar/useRowNav';
import { WorkspaceStatus } from '../sidebar/WorkspaceStatus';
import { IconButton } from '../ui/IconButton';
import { SidebarItem } from '../ui/SidebarItem';

/** What the sidebar holds on a computer, as a page of its own: search, the Inbox, the Calendar, then every list. */
export function BrowseView({ onOpenSearch, onNewObject }: { onOpenSearch?: () => void; onNewObject?: () => void }): ReactElement {
  const { openTarget } = useNav();
  const nav = useRowNav();
  const { theme, toggle } = useTheme();
  const inbox = useWorkspaceSelector((s) => s.inboxObjects.length);
  const trash = useWorkspaceSelector((s) => s.trash.length);
  const setup = useListenSelector(needsSetup);
  return (
    <ViewShell label="Browse" heading="Browse" doc className="app-view--browse">
      <button type="button" className="app-search" onClick={onOpenSearch}>
        <DsIcon name="Search" size={18} />
        <span>Search everything…</span>
      </button>
      <div className="app-section">
        <div className="app-section__rows">
          <RecordingRow />
          <SidebarItem icon={<DsIcon name="Inbox" />} label="Inbox" count={inbox || undefined} {...nav({ kind: 'inbox' })} />
          <SidebarItem icon={<DsIcon name="Calendar" />} label="Calendar" {...nav({ kind: 'calendar' })} />
        </div>
      </div>
      <SidebarLists onNewObject={onNewObject} />
      <div className="app-section">
        <div className="app-section__rows">
          {trash > 0 ? <SidebarItem icon={<DsIcon name="Trash" />} label="Trash" count={trash} {...nav({ kind: 'trash' })} /> : null}
          <SidebarItem icon={<DsIcon name="Settings" />} label="Settings" dot={setup} {...nav({ kind: 'settings' })} />
        </div>
      </div>
      <div className="app-ws">
        <WorkspaceStatus onSettings={() => openTarget({ kind: 'settings', section: 'sync' })} />
        <IconButton label="Switch theme" onClick={() => toggle()}>
          {theme === 'dark' ? <DsIcon name="Sun" /> : <DsIcon name="Moon" />}
        </IconButton>
      </div>
    </ViewShell>
  );
}
