import { SquareArrowOutUpRight } from 'lucide-react';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import type { ViewTarget } from '../../lib/nav/target';
import { useLayout } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { ProgressRing } from '../ui/ProgressRing';
import { SidebarItem } from '../ui/SidebarItem';
import type { MoreMenuItem } from '../ui/MoreMenu';
import { SidebarRow } from './SidebarRow';
import { objectLabel } from '../../lib/objectLabel';
import { useObjectMenuItems, type Feedback } from '../object-view/useObjectMenuItems';
import { showToast } from '../toast/toastStore';
import { meetingDay } from '../object-chip/refMeta';
import { formatDueLabel } from '../../lib/tasks/format';
import { progressLabel, todoProgress } from '../../lib/tasks/progress';
import { objectTaskState } from '../../lib/tasks/statusLabel';
import { todayIso } from '../../lib/date/day';

interface Props {
  object: AnnotoObject;
  type?: ObjectType;
  active: boolean;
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
export function ObjectListItem({ object, type, active, level, onSelect }: Props) {
  const { openInNewTab } = useLayout();
  const label = objectLabel(object.title);
  const target: ViewTarget = { kind: 'object', objectId: object.id };
  // Two meetings of the same name are told apart by their day.
  const day = meetingDay(object, type);
  // What is being worked on shows how far along its to-dos are.
  const doing = !!type && objectTaskState(object.properties, type.properties) === 'doing';
  const progress = useWorkspaceSelector((s) => (doing ? todoProgress(s.tasks, object.id) : null));
  const { favorite, copyLink, trash } = useObjectMenuItems(object, toastFeedback);
  const items: MoreMenuItem[] = [
    { id: 'new-tab', label: 'Open in new tab', icon: <SquareArrowOutUpRight />, onSelect: () => openInNewTab(target) },
    favorite,
    copyLink,
    trash,
  ];
  return (
    <li>
      <SidebarRow menuLabel={`More for ${label}`} items={items} counted={day !== null || progress !== null}>
        <SidebarItem
          label={label}
          count={day ? formatDueLabel(day, todayIso()) : progress ? <><ProgressRing {...progress} /><span className="an-side__sr">, {progressLabel(progress)}</span></> : undefined}
          active={active}
          color={asTypeColor(type?.color)}
          icon={resolveTypeIcon(type?.icon)}
          level={level}
          onClick={(e) => (e.metaKey || e.ctrlKey ? openInNewTab(target) : onSelect(object.id))}
          onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); openInNewTab(target); } }}
        />
      </SidebarRow>
    </li>
  );
}
