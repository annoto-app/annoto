import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from '../../lib/icons/ui';
import { IconButton } from './IconButton';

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

export interface MoreMenuProps {
  items: MoreMenuItem[];
  /** Accessible label for the trigger. @default "More" */
  label?: string;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-more-menu-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-more-menu-css';
  s.textContent = `
.an-more { position: relative; display: inline-flex; }
/* Same menu recipe as app.css's "Menus & popovers" block. */
.an-more__pop {
  position: absolute; top: calc(100% + var(--popover-offset)); right: 0; z-index: var(--z-popover); min-width: var(--popover-min-width);
  display: flex; flex-direction: column; padding: var(--space-1);
  background: var(--surface-raised); border: 1px solid var(--border-default);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-popover);
}
.an-more__item {
  display: flex; align-items: center; gap: var(--space-2); width: 100%; min-height: 32px; text-align: left;
  padding: 0 var(--space-2); border: 0; border-radius: var(--radius-md); background: none; cursor: pointer; white-space: nowrap;
  font: var(--type-ui); color: var(--text-primary); transition: var(--transition-colors);
}
.an-more__item:hover { background: var(--surface-hover); }
.an-more__item:focus-visible { background: var(--surface-selected); outline: none; } /* the keyboard row: same tint as the slash menu and ⌘K */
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
    case 'ArrowUp': return (current - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/** The "…" button and its menu (WAI-ARIA menu button): arrows, Home and End move, Esc closes back to the button. */
export function MoreMenu({ items, label = 'More' }: MoreMenuProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    itemRefs.current[0]?.focus();
    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [open]);

  function onMenuKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // an Esc that closes the menu does not also close the view behind it
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    const current = itemRefs.current.findIndex((el) => el === document.activeElement);
    const next = nextIndex(e.key, current, items.length);
    if (next === null) return;
    e.preventDefault();
    itemRefs.current[next]?.focus();
  }

  return (
    <div className="an-more" ref={rootRef}>
      <IconButton
        ref={triggerRef}
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); }
        }}
      >
        <MoreHorizontal />
      </IconButton>
      {open && (
        <div className="an-more__pop" role="menu" aria-label={label} onKeyDown={onMenuKeyDown}>
          {items.map((item, i) => (
            <React.Fragment key={item.id}>
              {item.separated && i > 0 ? <div className="an-more__sep" role="separator" /> : null}
              <button
                ref={(el) => { itemRefs.current[i] = el; }}
                type="button"
                role="menuitem"
                tabIndex={-1}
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
        </div>
      )}
    </div>
  );
}
