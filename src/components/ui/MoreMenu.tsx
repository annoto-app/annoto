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
  position: absolute; top: calc(100% + 6px); right: 0; z-index: var(--z-popover); min-width: 180px;
  display: flex; flex-direction: column; padding: var(--space-1);
  background: var(--surface-raised); border: 1px solid var(--border-default);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-popover);
}
.an-more__item {
  display: flex; align-items: center; gap: var(--space-2); width: 100%; min-height: 32px; text-align: left;
  padding: 0 var(--space-2); border: 0; border-radius: var(--radius-md); background: none; cursor: pointer; white-space: nowrap;
  font: var(--type-ui); color: var(--text-primary); transition: var(--transition-colors);
}
.an-more__item:is(:hover, :focus-visible) { background: var(--surface-hover); outline: none; }
.an-more__item svg { width: 15px; height: 15px; flex: none; color: var(--text-tertiary); }
.an-more__item--danger { color: var(--status-danger); }
.an-more__item--danger svg { color: var(--status-danger); }
`;
  document.head.appendChild(s);
}

export function MoreMenu({ items, label = 'More' }: MoreMenuProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="an-more" ref={rootRef}>
      <IconButton
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreHorizontal />
      </IconButton>
      {open && (
        <div className="an-more__pop" role="menu">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={`an-more__item ${item.danger ? 'an-more__item--danger' : ''}`}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
