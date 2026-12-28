import React from 'react';
import type { TypeColor } from './Tag';
import { Rolling } from './Rolling';

export interface SidebarItemProps {
  /** Row label. */
  label: React.ReactNode;
  /** Leading icon node (object-type or section icon). */
  icon?: React.ReactNode;
  /** Tint the icon, and the row under the pointer or selected, with an object-type color. */
  color?: TypeColor;
  /** Selected state. @default false */
  active?: boolean;
  /** Trailing count / badge value, or a short quiet hint. */
  count?: React.ReactNode;
  /** A small amber dot at the end: something here needs the person. */
  dot?: boolean;
  /** Indentation depth: a level lines the label up with the label of the row above it. @default 0 */
  level?: number;
  /** Show a disclosure twist for nested groups. @default false */
  collapsible?: boolean;
  /** Twist open state. @default false */
  expanded?: boolean;
  /** Fired when the twist is clicked (separate from row onClick). */
  onToggle?: (e: React.MouseEvent) => void;
  href?: string;
  onClick?: (e: React.MouseEvent) => void;
  /** Middle-click (button 1) handler — used for open-in-new-tab. */
  onAuxClick?: (e: React.MouseEvent) => void;
  className?: string;
  style?: React.CSSProperties;
  /** ARIA role override — e.g. "menuitem" when the row lives in a role="menu" list. */
  role?: string;
  /** A row that is busy and takes no clicks (buttons only). */
  disabled?: boolean;
  /** Tooltip: the whole text when the label is cut short. */
  title?: string;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-sidebaritem-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-sidebaritem-css';
  s.textContent = `
.an-side__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.an-side__dot { flex: none; width: 7px; height: 7px; margin-left: auto; border-radius: 50%; background: var(--status-warning); }
.an-side {
  /* relative: contains the absolute .an-side__sr, else it escapes the sidebar's overflow and lengthens the page.
     min-width 0: a long title truncates instead of widening the row past the sidebar. */
  position: relative; min-width: 0;
  display: flex; align-items: center; gap: 8px; width: 100%;
  height: var(--row-height); padding: 0 8px; border: 0; background: transparent;
  border-radius: var(--radius-md); cursor: pointer; text-align: left;
  font: var(--type-ui); color: var(--text-secondary); text-decoration: none;
  transition: var(--transition-colors);
}
.an-side:hover { background: var(--_hover, var(--surface-hover)); color: var(--text-primary); }
.an-side--active, .an-side--active:hover { background: var(--_soft, var(--surface-active)); color: var(--text-primary); font-weight: var(--weight-medium); }
.an-side__twist { display: inline-flex; flex: none; width: 14px; color: var(--text-tertiary); transition: transform var(--dur-fast) var(--ease-out); }
.an-side__twist svg { width: 11px; height: 11px; }
.an-side__twist--open { transform: rotate(90deg); }
.an-side__twist--hidden { visibility: hidden; }
.an-side__icon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 18px; height: 18px; color: var(--_tint, var(--text-tertiary)); }
.an-side__icon svg { width: 16px; height: 16px; }
.an-side--active .an-side__icon { color: var(--_tint, var(--text-secondary)); }
.an-side__label { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.an-side__count { flex: none; font: var(--type-caption); color: var(--text-tertiary); font-variant-numeric: tabular-nums; padding-left: 4px; }
.an-side--active .an-side__count { color: var(--text-secondary); }
`;
  document.head.appendChild(s);
}

/** The icon and its gap: a row without an icon, one level in, starts its label where its parent's starts. */
const LEVEL_INDENT = 18 + 8;

export function SidebarItem(props: SidebarItemProps): React.ReactElement {
  const {
    label,
    icon,
    color,
    active = false,
    count,
    dot = false,
    level = 0,
    collapsible = false,
    expanded = false,
    onToggle,
    className = '',
    onClick,
    onAuxClick,
    href,
    style,
    role,
    disabled,
    title,
  } = props;

  const styleVars = {
    paddingLeft: `${8 + level * LEVEL_INDENT}px`,
    ...(color ? { '--_tint': `var(--type-${color}-solid)`, '--_soft': `var(--type-${color}-soft)`, '--_hover': `color-mix(in oklab, var(--type-${color}-soft) 60%, transparent)` } : {}),
    ...style,
  } as React.CSSProperties;

  const Comp: React.ElementType = href ? 'a' : 'button';
  const cls = ['an-side', active ? 'an-side--active' : '', className].filter(Boolean).join(' ');

  return (
    <Comp
      className={cls}
      style={styleVars}
      onClick={(e: React.MouseEvent<HTMLElement>) => {
        onClick?.(e);
        // A pointer click selects, it does not park keyboard focus here: else the next
        // shortcut typed (E to archive, ⌘K…) lights a focus ring on the sidebar row.
        if (e.detail > 0) e.currentTarget.blur();
      }}
      onAuxClick={onAuxClick}
      type={Comp === 'button' ? 'button' : undefined}
      href={href}
      role={role}
      disabled={Comp === 'button' ? disabled : undefined}
      data-tooltip={title}
      aria-current={active ? 'true' : undefined}
    >
      <span
        className={`an-side__twist ${expanded ? 'an-side__twist--open' : ''} ${collapsible ? '' : 'an-side__twist--hidden'}`}
        onClick={collapsible && onToggle ? (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); onToggle(e); } : undefined}
      >
        <svg viewBox="0 0 12 12" fill="none">
          <path d="M4 2.5 8 6l-4 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {icon ? <span className="an-side__icon" aria-hidden="true">{icon}</span> : null}
      <span className="an-side__label">{label}</span>
      {count !== undefined && count !== null ? <span className="an-side__count">{typeof count === 'number' ? <Rolling value={count} /> : count}</span> : null}
      {dot ? <><span className="an-side__dot" data-tooltip="Needs setup" aria-hidden="true" /><span className="an-side__sr">, needs setup</span></> : null}
    </Comp>
  );
}
