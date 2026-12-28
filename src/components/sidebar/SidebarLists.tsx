import { useMemo, type ReactElement } from 'react';
import { SquareArrowOutUpRight } from 'lucide-react';
import type { AnnotoObject } from '../../types/domain';
import { useCollapsedTypes } from '../../hooks/useCollapsedTypes';
import { isPhone } from '../../hooks/usePhone';
import { DsIcon } from '../../lib/icons/DsIcon';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import { useLayout, useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useDeleteCollection } from '../collection/useDeleteCollection';
import { IconButton } from '../ui/IconButton';
import { SidebarItem } from '../ui/SidebarItem';
import { FavoritesSection, FAVORITES_SECTION } from './FavoritesSection';
import { SidebarRow } from './SidebarRow';
import { TypeSection } from './TypeSection';
import { useRowNav } from './useRowNav';

const NONE: AnnotoObject[] = [];

/** On a phone the types are a list first, each folded; what is starred is in sight. */
const foldedOnPhone = (id: string): boolean => isPhone() && id !== FAVORITES_SECTION;

/** What the workspace holds: favorites, objects by type, tags, collections. In the sidebar, and on a phone's Browse. */
export function SidebarLists({ onNewObject }: { onNewObject?: () => void }): ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const tags = useWorkspaceSelector((s) => s.tags);
  const collectionDefs = useWorkspaceSelector((s) => s.collectionDefs);
  const createCollectionDef = useWorkspaceSelector((s) => s.createCollectionDef);
  const deleteCollection = useDeleteCollection();
  const { currentTarget, openTarget, leave } = useNav();
  const { openInNewTab } = useLayout();
  const nav = useRowNav();
  // Per-type expand/collapse, persisted across reloads (localStorage).
  const { isExpanded, toggle: toggleType } = useCollapsedTypes(foldedOnPhone);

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

  // collectionDefs (via listAll) already excludes owner-scoped contextual defs; drop the builtins.
  const userCollections = collectionDefs.filter((d) => d.id !== 'inbox' && d.id !== 'tasks');
  const newCollection = () =>
    void createCollectionDef().then((id) => { if (id) openTarget({ kind: 'collection', collectionId: id }); });
  const removeCollection = (id: string) => {
    const wasOpen = currentTarget.kind === 'collection' && currentTarget.collectionId === id;
    // Undo opens it again when it was open.
    void deleteCollection(id, wasOpen ? (back) => openTarget({ kind: 'collection', collectionId: back }) : undefined);
    // Leaving the open collection on-screen after its def is gone would render a dead route.
    if (wasOpen) leave();
  };

  return (
    <>
      <FavoritesSection expanded={isExpanded(FAVORITES_SECTION)} onToggle={() => toggleType(FAVORITES_SECTION)} nav={nav} />
      <div className="app-section">
        <div className="app-section__head">
          <span>Objects</span>
          <IconButton label="New object" size="sm" onClick={() => onNewObject?.()}><DsIcon name="Plus" size={15} /></IconButton>
        </div>
        <div className="app-section__rows">
          {nonDailyTypes.map((t) => (
            <TypeSection key={t.id} type={t} objects={byType.get(t.id) ?? NONE} expanded={isExpanded(t.id)} onToggle={() => toggleType(t.id)} />
          ))}
        </div>
      </div>

      {tags.length > 0 && (
        <div className="app-section sidebar-tags">
          <div className="app-section__head"><span>Tags</span></div>
          <div className="app-section__rows">
            {tags.map((t) => (
              <SidebarItem key={t.id} icon={<DsIcon name="Hash" />} color={asTypeColor(t.color)} label={t.name} active={currentTarget.kind === 'tag' && currentTarget.tagId === t.id} {...nav({ kind: 'tag', tagId: t.id })} />
            ))}
          </div>
        </div>
      )}

      <div className="app-section sidebar-collections">
        <div className="app-section__head">
          <span>Collections</span>
          <IconButton label="New collection" size="sm" onClick={newCollection}><DsIcon name="Plus" size={15} /></IconButton>
        </div>
        <div className="app-section__rows">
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
    </>
  );
}
