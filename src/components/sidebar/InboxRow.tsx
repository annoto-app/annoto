import type { ComponentProps, ReactElement } from 'react';
import { DsIcon } from '../../lib/icons/DsIcon';
import { useInboxDrop } from '../inbox/useInboxDrop';
import { SidebarItem } from '../ui/SidebarItem';

/** Inbox in the sidebar: also where a file or a link can be dropped from anywhere, whatever page is open. */
export function InboxRow(props: Pick<ComponentProps<typeof SidebarItem>, 'count' | 'active' | 'onClick' | 'onAuxClick'>): ReactElement {
  const { over, drop } = useInboxDrop();
  return (
    <div className={over ? 'inbox-row drag-over' : 'inbox-row'} {...drop}>
      <SidebarItem icon={<DsIcon name="Inbox" />} label="Inbox" {...props} />
    </div>
  );
}
