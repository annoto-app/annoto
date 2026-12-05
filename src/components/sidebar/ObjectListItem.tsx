import type { ReactNode } from 'react';
import { SquareArrowOutUpRight } from 'lucide-react';
import type { AnnotoObject } from '../../types/domain';
import type { TypeColor } from '../../lib/typeColor';
import type { ViewTarget } from '../../lib/nav/target';
import { useLayout } from '../../stores/NavContext';
import { SidebarItem } from '../ui/SidebarItem';
import type { MoreMenuItem } from '../ui/MoreMenu';
import { SidebarRow } from './SidebarRow';
import { objectLabel } from '../../lib/objectLabel';
import { useObjectMenuItems, type Feedback } from '../object-view/useObjectMenuItems';
import { showToast } from '../toast/toastStore';

interface Props {
  object: AnnotoObject;
  active: boolean;
  color?: TypeColor;
  icon?: ReactNode;
  level?: number;
  onSelect: (id: string) => void;
}

/** The sidebar has no status line of its own: a copied link says so in a toast. */
const toastFeedback: Feedback = (ok, text) => void showToast({ key: 'copy-link', text, tone: ok ? 'done' : 'error' });

/**
 * An object in the sidebar: a click opens it (⌘/Ctrl or middle click in a new tab), and a More (⋯) button,
 * shown on hover or keyboard focus, holds what can be done to it (a right-click or Shift+F10 opens it too). Moving it to Trash is in there, with
 * the shared Undo toast, not a one-click ✕ on every row.
 */
export function ObjectListItem({ object, active, color, icon, level, onSelect }: Props) {
  const { openInNewTab } = useLayout();
  const label = objectLabel(object.title);
  const target: ViewTarget = { kind: 'object', objectId: object.id };
  const { favorite, copyLink, trash } = useObjectMenuItems(object, toastFeedback);
  const items: MoreMenuItem[] = [
    { id: 'new-tab', label: 'Open in new tab', icon: <SquareArrowOutUpRight />, onSelect: () => openInNewTab(target) },
    favorite,
    copyLink,
    trash,
  ];
  return (
    <li>
      <SidebarRow menuLabel={`More for ${label}`} items={items}>
        <SidebarItem
          label={label}
          active={active}
          color={color}
          icon={icon}
          level={level}
          onClick={(e) => (e.metaKey || e.ctrlKey ? openInNewTab(target) : onSelect(object.id))}
          onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); openInNewTab(target); } }}
        />
      </SidebarRow>
    </li>
  );
}
