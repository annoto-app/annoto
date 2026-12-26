import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import { SquareArrowOutUpRight } from 'lucide-react';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { ViewTarget } from '../../lib/nav/target';
import { useNav, useLayout } from '../../stores/NavContext';
import { useCreateObject } from '../search/useCreateObject';
import { pluralLabel } from '../../lib/objectLabel';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { DsIcon } from '../../lib/icons/DsIcon';
import { ChevronDown, ChevronRight } from '../../lib/icons/ui';
import { Collapse } from '../ui/Collapse';
import { SidebarItem } from '../ui/SidebarItem';
import { ObjectListItem } from './ObjectListItem';
import { SidebarRow } from './SidebarRow';

/** The newest of a type shown in the sidebar; the rest are one click away, on the type's page. */
export const SHOWN = 8;

interface Props {
  type: ObjectType;
  /** Its objects, newest first. */
  objects: AnnotoObject[];
  expanded: boolean;
  onToggle: () => void;
  /** The sidebar's click handlers: a plain click opens here, ⌘-click and middle-click in a new tab. */
  nav: (target: ViewTarget) => { onClick: (e: MouseEvent) => void; onAuxClick: (e: MouseEvent) => void };
}

/** A type in the sidebar: its row opens its page, the arrow (or ← →) folds the newest of its objects under it. */
export function TypeSection({ type, objects, expanded, onToggle, nav }: Props): ReactElement {
  const { currentTarget, openTarget } = useNav();
  const { openInNewTab } = useLayout();
  const { create } = useCreateObject();
  const target: ViewTarget = { kind: 'type', typeId: type.id };
  const plural = pluralLabel(type.name);
  const openId = currentTarget.kind === 'object' ? currentTarget.objectId : null;

  // "Show all" takes a row itself: one more than fits is simply shown.
  const all = objects.length <= SHOWN + 1;
  const newest = all ? objects : objects.slice(0, SHOWN);
  // The object on screen is always in the list, however old.
  const open = all ? undefined : objects.slice(SHOWN).find((o) => o.id === openId);
  const shown = open ? [...newest, open] : newest;

  const foldByKey = (e: KeyboardEvent) => {
    if (!(e.target as Element).closest('.an-side') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    if (expanded !== (e.key === 'ArrowRight')) onToggle();
  };

  return (
    <>
      <div onKeyDown={foldByKey}>
        <SidebarRow menuLabel={`More for ${plural}`} counted items={[
          { id: 'new', label: `New ${type.name}`, icon: <DsIcon name="Plus" />, onSelect: () => void create(type.id, '', 'replace') },
          { id: 'new-tab', label: 'Open in new tab', icon: <SquareArrowOutUpRight />, onSelect: () => openInNewTab(target) },
          { id: 'fold', label: expanded ? 'Collapse' : 'Expand', icon: expanded ? <ChevronRight /> : <ChevronDown />, onSelect: onToggle },
          { id: 'edit', label: 'Edit type', icon: <DsIcon name="Settings" />, separated: true, onSelect: () => openTarget({ kind: 'settings', section: 'types', typeId: type.id }) },
        ]}>
          <SidebarItem
            icon={resolveTypeIcon(type.icon)}
            color={asTypeColor(type.color)}
            label={plural}
            count={objects.length}
            collapsible
            expanded={expanded}
            onToggle={onToggle}
            active={currentTarget.kind === 'type' && currentTarget.typeId === type.id}
            {...nav(target)}
          />
        </SidebarRow>
      </div>
      <Collapse open={expanded}>
        {shown.map((o) => (
          <ObjectListItem key={o.id} object={o} type={type} active={o.id === openId} level={1} onSelect={(id) => openTarget({ kind: 'object', objectId: id })} />
        ))}
        {objects.length === 0 ? <p className="sidebar-none">No {plural.toLowerCase()} yet</p> : null}
        {all ? null : <SidebarItem level={1} className="sidebar-all" label={`Show all ${objects.length}`} {...nav(target)} />}
      </Collapse>
    </>
  );
}
