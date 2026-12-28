import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isPhone } from '../../hooks/usePhone';
import { MoreHorizontal } from '../../lib/icons/ui';
import { IconButton } from './IconButton';
import { useMenuGestures } from './useMenuGestures';

export interface MoreMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  /** Renders the item with danger styling. */
  danger?: boolean;
  /** Its shortcut, shown at the row's end (e.g. "⌘L"). */
  hint?: string;
  /** A divider above it: sets it apart from the actions before (e.g. Delete). */
  separated?: boolean;
}

/** A point in the window, as a mouse event's clientX/clientY. */
export interface MenuPoint { x: number; y: number }

/** Opens the menu from outside its button: a right-click on its row, or Shift+F10. */
export interface MoreMenuHandle {
  /** At `at` (its top-left corner there), or under the button as a click opens it. */
  open(at?: MenuPoint): void;
}

export interface MoreMenuProps {
  items: MoreMenuItem[];
  ref?: React.Ref<MoreMenuHandle>;
  /** Accessible label for the trigger. @default "More" */
  label?: string;
  /** The trigger's size: `sm` in a dense row (a sidebar item). @default "md" */
  size?: 'sm' | 'md';
  /** false: no "…" button, a right-click menu alone (a tab's); focus goes back to what had it. @default true */
  trigger?: boolean;
  /** The trigger's glyph, for a menu that is not the "…" one (a + to add). @default … */
  icon?: React.ReactNode;
}

/** The least room kept to the window's edge. The gap to the trigger is every popover's, --popover-offset. */
const EDGE_PX = 8;
const FALLBACK_GAP_PX = 6;

if (typeof document !== 'undefined' && !document.getElementById('annoto-more-menu-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-more-menu-css';
  s.textContent = `
.an-more { position: relative; display: inline-flex; }
/* Same menu recipe as app.css's "Menus & popovers" block. On the body, placed from the trigger: a scrolling or
   clipping parent (the sidebar's list, a folded type) would cut it off. */
.an-more__pop {
  position: fixed; top: 0; left: 0; z-index: var(--z-popover); min-width: var(--popover-min-width);
  display: flex; flex-direction: column; padding: var(--space-1);
  background: var(--surface-raised); border: 1px solid var(--border-default);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-popover); outline: none;
  -webkit-user-select: none; user-select: none;
}
.an-more__item {
  display: flex; align-items: center; gap: var(--space-2); width: 100%; min-height: 32px; text-align: left;
  padding: 0 var(--space-2); border: 0; border-radius: var(--radius-md); background: none; cursor: pointer; white-space: nowrap;
  font: var(--type-ui); color: var(--text-primary); /* no fade: one row is lit at any instant */
}
/* One row is lit, the focused one: the pointer and the keys both move it. The tint of the slash menu and ⌘K. */
.an-more__item:focus { background: var(--surface-selected); outline: none; }
.an-more__item svg { width: 15px; height: 15px; flex: none; color: var(--text-tertiary); }
.an-more__item--danger { color: var(--status-danger); }
.an-more__item--danger svg { color: var(--status-danger); }
.an-more__hint { margin-left: auto; padding-left: var(--space-3); font: var(--type-caption); font-family: var(--font-mono); color: var(--text-tertiary); }
.an-more__sep { height: 1px; margin: var(--space-1) calc(var(--space-1) * -1); background: var(--border-subtle); }
`;
  document.head.appendChild(s);
}

/** Where focus goes for a key in the open menu; null for keys the menu does not take. */
function nextIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown': return (current + 1) % count;
    case 'ArrowUp': return current <= 0 ? count - 1 : current - 1;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/** The "…" button and its menu (WAI-ARIA menu button): arrows, Home and End move, Esc closes back to the button. */
export function MoreMenu({ items, label = 'More', size = 'md', trigger: hasTrigger = true, icon = <MoreHorizontal />, ref }: MoreMenuProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  // Where a right-click opened it; null: under the trigger.
  const [point, setPoint] = useState<MenuPoint | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Without a button of its own, what had the focus when it opened.
  const openedFrom = useRef<HTMLElement | null>(null);
  // Opened by the pointer, no row is lit until it is over one.
  const byPointer = useRef(false);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) (triggerRef.current ?? openedFrom.current)?.focus();
  };

  useImperativeHandle(ref, () => ({
    open: (at) => {
      byPointer.current = !!at && document.documentElement.dataset.input === 'pointer';
      openedFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPoint(at ?? null);
      setOpen(true);
    },
  }), []);

  // Under the trigger, its right edges lined up, or at the right-click's point, its left corner there; above
  // when the window has no room below. Placed before paint, then the first action takes focus.
  useLayoutEffect(() => {
    const pop = popRef.current;
    const trigger = triggerRef.current;
    if (!open || !pop || (!trigger && !point)) return;
    const gap = point ? 0 : parseFloat(getComputedStyle(pop).getPropertyValue('--popover-offset')) || FALLBACK_GAP_PX;
    const t = point ? { top: point.y, bottom: point.y, right: point.x } : trigger!.getBoundingClientRect();
    const { width, height } = pop.getBoundingClientRect();
    const fitsBelow = t.bottom + gap + height <= window.innerHeight - EDGE_PX;
    const top = fitsBelow ? t.bottom + gap : Math.max(EDGE_PX, t.top - gap - height);
    const start = point ? point.x : t.right - width;
    const left = Math.min(Math.max(EDGE_PX, start), window.innerWidth - EDGE_PX - width);
    pop.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
    pop.dataset.side = fitsBelow ? 'bottom' : 'top'; // grows out of the corner nearest the trigger or the point
    (byPointer.current ? pop : itemRefs.current[0])?.focus({ preventScroll: true });
  }, [open, point]);

  useEffect(() => {
    if (!open) return;
    const inside = (node: EventTarget | null) => node instanceof Node && (rootRef.current?.contains(node) || popRef.current?.contains(node));
    const onDocMouseDown = (e: MouseEvent) => { if (!inside(e.target)) setOpen(false); };
    // The menu stays where it was placed: a scroll or a resize under it closes it rather than leave it adrift.
    // On a phone it is a sheet at the bottom, which follows nothing.
    const onMove = (e: Event) => { if (!isPhone() && !inside(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  const { press, pressedOpen, typeAhead } = useMenuGestures({
    root: rootRef,
    pop: popRef,
    open: () => { byPointer.current = true; setPoint(null); setOpen(true); },
    close: () => close(true),
  });

  function onMenuKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // an Esc that closes the menu does not also close the view behind it
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      // The menu lives at the end of the page: back on the trigger, so Tab goes on from where the menu opened.
      e.preventDefault();
      close(true);
      return;
    }
    const found = typeAhead(e, items.map((item) => item.label));
    if (found !== null) { itemRefs.current[found]?.focus(); return; }
    const current = itemRefs.current.findIndex((el) => el === document.activeElement);
    const next = nextIndex(e.key, current, items.length);
    if (next === null) return;
    e.preventDefault();
    itemRefs.current[next]?.focus();
  }

  return (
    <div className="an-more" ref={rootRef} data-open={open || undefined}>
      {hasTrigger && <IconButton
        ref={triggerRef}
        size={size}
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerDown={(e) => press(e, open)}
        // Keeps the focus off the button, so the menu that opened on the press keeps it.
        onMouseDown={(e) => { if (pressedOpen()) e.preventDefault(); }}
        onClick={(e) => {
          if (e.detail > 0 && pressedOpen()) return; // the press already opened it
          byPointer.current = e.detail > 0;
          setPoint(null);
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) { e.preventDefault(); byPointer.current = false; setPoint(null); setOpen(true); }
        }}
      >
        {icon}
      </IconButton>}
      {open && createPortal(
        <div ref={popRef} className="an-more__pop" role="menu" tabIndex={-1} onPointerLeave={() => popRef.current?.focus({ preventScroll: true })} aria-label={label} data-anchor={point ? 'point' : undefined} onKeyDown={onMenuKeyDown}>
          {items.map((item, i) => (
            <React.Fragment key={item.id}>
              {item.separated && i > 0 ? <div className="an-more__sep" role="separator" /> : null}
              <button
                ref={(el) => { itemRefs.current[i] = el; }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onPointerMove={(e) => { if (e.pointerType !== 'touch') e.currentTarget.focus({ preventScroll: true }); }}
                className={`an-more__item ${item.danger ? 'an-more__item--danger' : ''}`}
                onClick={() => {
                  close(true);
                  item.onSelect();
                }}
              >
                {item.icon}
                {item.label}
                {item.hint ? <kbd className="an-more__hint" aria-hidden="true">{item.hint}</kbd> : null}
              </button>
            </React.Fragment>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
