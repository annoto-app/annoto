import { useRef, type ReactNode } from 'react';
import { MoreMenu, type MoreMenuHandle, type MoreMenuItem } from '../ui/MoreMenu';

interface Props {
  /** The row itself: a SidebarItem. */
  children: ReactNode;
  /** The More (⋯) menu's actions and accessible name. */
  items: MoreMenuItem[];
  menuLabel: string;
  /** The row ends with a count or a date: the menu button takes its place on hover instead of a gap beside it. */
  counted?: boolean;
}

/** Opens a context menu from the keyboard, as the menu key or Shift+F10 does in every desktop app. */
const isMenuKey = (e: React.KeyboardEvent): boolean => e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10');

/**
 * A sidebar row with its More (⋯) menu: a right-click on the row opens the same menu at the pointer, and the
 * menu key or Shift+F10 opens it from the keyboard. Events from the open menu (in a portal, so React still
 * bubbles them here) are left alone.
 */
export function SidebarRow({ children, items, menuLabel, counted = false }: Props) {
  const menu = useRef<MoreMenuHandle>(null);
  const inRow = (e: React.SyntheticEvent) => e.target instanceof Node && e.currentTarget.contains(e.target);
  return (
    <div
      className={counted ? 'sidebar-row sidebar-row--counted' : 'sidebar-row'}
      onContextMenu={(e) => {
        if (!inRow(e)) return;
        e.preventDefault();
        menu.current?.open({ x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => {
        if (!inRow(e) || !isMenuKey(e)) return;
        e.preventDefault();
        menu.current?.open();
      }}
    >
      {children}
      <MoreMenu ref={menu} size="sm" label={menuLabel} items={items} />
    </div>
  );
}
