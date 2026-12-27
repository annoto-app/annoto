import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { dropIndex, favoritesOf } from '../../lib/favorites/favorites';
import { objectLabel } from '../../lib/objectLabel';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { DsIcon } from '../../lib/icons/DsIcon';
import { ChevronRight } from '../../lib/icons/ui';
import { SidebarItem } from '../ui/SidebarItem';
import { IconButton } from '../ui/IconButton';
import { Collapse } from '../ui/Collapse';
import { ListMotion } from '../ui/ListMotion';

/** The sidebar's collapse key for this section (useCollapsedTypes keeps type ids and this). */
export const FAVORITES_SECTION = 'favorites';

interface Props {
  expanded: boolean;
  onToggle: () => void;
  /** The sidebar's click handlers: a plain click opens here, ⌘-click and middle-click in a new tab. */
  nav: (target: ViewTarget) => { onClick: (e: MouseEvent) => void; onAuxClick: (e: MouseEvent) => void };
}

interface Drag { id: string; over: string | null; after: boolean }

/** Starred objects at the top of the sidebar (#28): drag, or Alt+↑/↓, to reorder. Hidden while nothing is starred. */
export function FavoritesSection({ expanded, onToggle, nav }: Props): ReactElement | null {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const toggleFavorite = useWorkspaceSelector((s) => s.toggleFavorite);
  const moveFavorite = useWorkspaceSelector((s) => s.moveFavorite);
  const { currentTarget } = useNav();
  const favorites = useMemo(() => favoritesOf(objects), [objects]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** The row moved from the keyboard: React re-inserts it, which drops focus, so it is focused again. */
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    const row = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-favorite]') ?? [])].find((el) => el.dataset.favorite === id);
    row?.querySelector<HTMLElement>('.an-side')?.focus();
  }, [favorites]);

  if (!favorites.length) return null;

  const typeOf = (typeId: string) => objectTypes.find((t) => t.id === typeId);

  function dragOver(e: DragEvent<HTMLLIElement>, id: string) {
    if (!drag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const box = e.currentTarget.getBoundingClientRect();
    const after = e.clientY > box.top + box.height / 2;
    if (drag.over !== id || drag.after !== after) setDrag({ ...drag, over: id, after });
  }

  function drop(e: DragEvent<HTMLLIElement>, overIndex: number) {
    e.preventDefault();
    if (!drag) return;
    const from = favorites.findIndex((o) => o.id === drag.id);
    const after = drag.over === favorites[overIndex].id ? drag.after : false;
    setDrag(null);
    if (from >= 0) void moveFavorite(drag.id, dropIndex(from, overIndex, after));
  }

  function reorderByKey(e: KeyboardEvent<HTMLLIElement>, id: string, index: number) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    refocus.current = id;
    void moveFavorite(id, index + (e.key === 'ArrowUp' ? -1 : 1));
  }

  return (
    <div className="app-section sidebar-favorites" data-move-root="">
      <ListMotion order={favorites.map((o) => o.id).join()} />
      <div className="app-section__head">
        <button type="button" className="app-section__toggle" aria-expanded={expanded} onClick={onToggle}>
          <span>Favorites</span>
          <ChevronRight size={12} aria-hidden="true" />
        </button>
      </div>
      <Collapse open={expanded}>
        <ul className="fav-list" aria-label="Favorites" ref={listRef}>
          {favorites.map((o, i) => {
            const type = typeOf(o.typeId);
            const label = objectLabel(o.title);
            const target: ViewTarget = { kind: 'object', objectId: o.id };
            const dropSide = drag?.over === o.id && drag.id !== o.id ? (drag.after ? ' is-drop-after' : ' is-drop-before') : '';
            return (
              <li
                key={o.id}
                data-favorite={o.id}
                data-move={o.id}
                className={`sidebar-row fav-row${drag?.id === o.id ? ' is-dragging' : ''}${dropSide}`}
                draggable
                onDragStart={(e) => {
                  // WebKit needs some data set for the drag to start at all.
                  e.dataTransfer.setData('text/plain', o.id);
                  e.dataTransfer.effectAllowed = 'move';
                  setDrag({ id: o.id, over: null, after: false });
                }}
                onDragOver={(e) => dragOver(e, o.id)}
                onDrop={(e) => drop(e, i)}
                onDragEnd={() => setDrag(null)}
                onKeyDown={(e) => reorderByKey(e, o.id, i)}
              >
                <SidebarItem
                  icon={resolveTypeIcon(type?.icon)}
                  color={asTypeColor(type?.color)}
                  label={label}
                  title={label}
                  active={currentTarget.kind === 'object' && currentTarget.objectId === o.id}
                  {...nav(target)}
                />
                <IconButton label={`Remove ${label} from favorites`} size="sm" className="fav-row__unstar" onClick={() => void toggleFavorite(o.id)}>
                  <DsIcon name="Star" fill="currentColor" />
                </IconButton>
              </li>
            );
          })}
        </ul>
      </Collapse>
    </div>
  );
}
