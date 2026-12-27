import { useState, type KeyboardEvent, type ReactElement } from 'react';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { useNav } from '../../stores/NavContext';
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

/** The newest of a type shown in the sidebar; "Show all" lists the rest in place. */
export const SHOWN = 8;

/** Half a level: enough to sit under the type, and long titles keep their room next to the icon. */
const INDENT = 0.5;

interface Props {
  type: ObjectType;
  /** Its objects, newest first. */
  objects: AnnotoObject[];
  expanded: boolean;
  onToggle: () => void;
}

/** A type in the sidebar: its row (or ← →) folds the newest of its objects under it. */
export function TypeSection({ type, objects, expanded, onToggle }: Props): ReactElement {
  const { currentTarget, openTarget } = useNav();
  const { create } = useCreateObject();
  const [showAll, setShowAll] = useState(false);
  const plural = pluralLabel(type.name);
  const openId = currentTarget.kind === 'object' ? currentTarget.objectId : null;

  // "Show all" takes a row itself: one more than fits is simply shown.
  const fits = objects.length <= SHOWN + 1;
  const all = fits || showAll;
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
            onClick={onToggle}
          />
        </SidebarRow>
      </div>
      <Collapse open={expanded}>
        <ul className="fav-list">
          {shown.map((o) => (
            <ObjectListItem key={o.id} object={o} type={type} active={o.id === openId} level={INDENT} onSelect={(id) => openTarget({ kind: 'object', objectId: id })} />
          ))}
        </ul>
        {objects.length === 0 ? <p className="sidebar-none">No {plural.toLowerCase()} yet</p> : null}
        {fits ? null : <SidebarItem level={INDENT} className="sidebar-all" label={showAll ? 'Show fewer' : `Show all ${objects.length}`} onClick={() => setShowAll(!showAll)} />}
      </Collapse>
    </>
  );
}
