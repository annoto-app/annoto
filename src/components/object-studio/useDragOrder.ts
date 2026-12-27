import { useLayoutEffect, useRef, useState, type DragEvent, type HTMLAttributes, type KeyboardEvent } from 'react';
import { dropIndex } from '../../lib/favorites/favorites';

interface Drag { id: string; over: string | null; after: boolean }

type Handle = Pick<HTMLAttributes<HTMLElement>, 'draggable' | 'onDragStart' | 'onDragEnd'>;
type Item = Pick<HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDrop' | 'onKeyDown'> & { 'data-drop'?: 'before' | 'after'; 'data-dragging'?: true };

interface DragOrder {
  /** What is grabbed: a grip, or the item itself. */
  handle: (id: string) => Handle;
  item: (id: string) => Item;
  /** Moves an item to `to`; what had the focus keeps it. */
  move: (id: string, to: number) => void;
}

/** Puts a short list in order by dragging, or with Alt and the arrows. `axis`: which way the list runs. */
export function useDragOrder(ids: readonly string[], onMove: (id: string, to: number) => void, axis: 'x' | 'y'): DragOrder {
  const [drag, setDrag] = useState<Drag | null>(null);
  // A moved item is put in the page again, which drops its focus.
  const held = useRef<HTMLElement | null>(null);
  const order = ids.join();
  useLayoutEffect(() => {
    held.current?.focus();
    held.current = null;
  }, [order]);

  const move = (id: string, to: number): void => {
    if (to < 0 || to >= ids.length || to === ids.indexOf(id)) return;
    held.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    onMove(id, to);
  };

  const [back, on] = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];

  return {
    move,
    handle: (id) => ({
      draggable: true,
      onDragStart: (e: DragEvent<HTMLElement>) => {
        e.stopPropagation();
        e.dataTransfer.setData('text/plain', id); // WebKit starts no drag without data
        e.dataTransfer.effectAllowed = 'move';
        const row = e.currentTarget.closest<HTMLElement>('[data-order-item]');
        if (row && row !== e.currentTarget) e.dataTransfer.setDragImage(row, 16, row.offsetHeight / 2);
        setDrag({ id, over: null, after: false });
      },
      onDragEnd: () => setDrag(null),
    }),
    item: (id) => ({
      'data-drop': drag?.over === id && drag.id !== id ? (drag.after ? 'after' : 'before') : undefined,
      'data-dragging': drag?.id === id || undefined,
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!drag) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const box = e.currentTarget.getBoundingClientRect();
        const after = axis === 'x' ? e.clientX > box.left + box.width / 2 : e.clientY > box.top + box.height / 2;
        if (drag.over !== id || drag.after !== after) setDrag({ ...drag, over: id, after });
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!drag) return;
        e.preventDefault();
        setDrag(null);
        move(drag.id, dropIndex(ids.indexOf(drag.id), ids.indexOf(id), drag.over === id && drag.after));
      },
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (!e.altKey || (e.key !== back && e.key !== on)) return;
        e.preventDefault();
        e.stopPropagation();
        move(id, ids.indexOf(id) + (e.key === back ? -1 : 1));
      },
    }),
  };
}

/** `list` with the item that `isIt` moved to `to`. */
export function movedTo<T>(list: readonly T[], isIt: (item: T) => boolean, to: number): T[] {
  const from = list.findIndex(isIt);
  if (from < 0) return [...list];
  return list.toSpliced(from, 1).toSpliced(to, 0, list[from]);
}
