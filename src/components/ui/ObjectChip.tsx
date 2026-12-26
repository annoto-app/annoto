import React from 'react';
import type { TypeColor } from './Tag';
import { splitTitlePrefix } from '../../lib/titlePrefix';

export interface ObjectChipProps {
  /** The referenced object's title. */
  title: React.ReactNode;
  /** Object-type display name (shown by the small variant), e.g. "Project". */
  typeName?: string;
  /** Object-type color key — drives icon tint & accent. */
  color?: TypeColor;
  /** Type icon node. Falls back to a generic page glyph. */
  icon?: React.ReactNode;
  /** Reference presentation: `row` is one line of a list of objects. @default "inline" */
  variant?: 'inline' | 'small' | 'row';
  /** A line of the object's text under the title (row). */
  snippet?: React.ReactNode;
  /** Quiet detail at the row's end: a date, or the type when it says something. */
  meta?: React.ReactNode;
  /** Buttons at the row's end, shown on hover and keyboard focus (row). */
  actions?: React.ReactNode;
  /** Right-click or the context-menu key on the row. */
  onContextMenu?: (e: React.MouseEvent) => void;
  onClick?: (e: React.MouseEvent) => void;
  href?: string;
  /** Inert state (e.g. a dangling/missing reference). Button variant only. */
  disabled?: boolean;
  /** Hover text, e.g. the real title of a link shown under an alias. */
  tooltip?: string;
  /** The object it opens: ⌘-click and a middle click open it in a new tab (components/peek/ObjectLinks). */
  objectId?: string;
  /** Resting on it shows a card of the object, in place of the tooltip. */
  peek?: boolean;
  className?: string;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-objectchip-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-objectchip-css';
  s.textContent = `
.an-obj { --_solid: var(--text-secondary); --_soft: var(--surface-sunken); font-family: var(--font-sans); text-decoration: none; color: inherit; }
.an-obj__icon { display: inline-flex; align-items: center; justify-content: center; flex: none; color: var(--_solid); background: var(--_soft); }
.an-obj__icon svg { width: 60%; height: 60%; display: block; }

/* inline — reads like a [[wikilink]] */
.an-obj--inline {
  display: inline-flex; align-items: center; gap: 4px; vertical-align: baseline;
  padding: 1px 5px 1px 4px; margin: 0 1px; border-radius: var(--radius-sm);
  font-size: 0.96em; font-weight: var(--weight-medium); color: var(--_solid);
  background: var(--_soft); cursor: pointer; line-height: 1.3; white-space: nowrap;
  transition: var(--transition-colors); border: 0;
}
.an-obj--inline:hover { filter: brightness(0.97) saturate(1.06); }
.an-obj:disabled { cursor: default; opacity: 0.55; font-style: italic; }
.an-obj:disabled:hover { filter: none; border-color: var(--border-default); box-shadow: var(--shadow-xs); }
.an-obj--inline .an-obj__icon { width: 15px; height: 15px; border-radius: 4px; }

/* small card */
.an-obj--small {
  display: inline-flex; align-items: center; gap: 10px; cursor: pointer;
  padding: 8px 12px 8px 9px; border-radius: var(--radius-lg);
  background: var(--surface-raised); border: 1px solid var(--border-default);
  box-shadow: var(--shadow-xs); transition: var(--transition-colors), box-shadow var(--dur-fast) var(--ease-standard);
  max-width: 280px;
}
.an-obj--small:hover { border-color: var(--border-strong); box-shadow: var(--shadow-sm); }
.an-obj--small .an-obj__icon { width: 30px; height: 30px; border-radius: var(--radius-md); }
.an-obj__body { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.an-obj__title { font: var(--type-ui-medium); color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.an-obj__type { font-size: var(--text-2xs); color: var(--_solid); font-weight: var(--weight-medium); }

/* row: one line in a list of objects (references, embeds, mentions). Full width, so rows line up. */
.an-obj--row {
  display: flex; align-items: flex-start; gap: var(--space-1); width: 100%; min-width: 0;
  border-radius: var(--radius-md); transition: var(--transition-colors);
}
.an-obj--row:hover { background: var(--surface-hover); }
.an-obj__main {
  display: flex; align-items: flex-start; gap: var(--space-2); flex: 1; min-width: 0;
  padding: 6px var(--space-2); border: 0; border-radius: inherit; background: none; color: inherit;
  font: var(--type-ui); text-align: left; text-decoration: none; cursor: pointer;
}
.an-obj__main:disabled { cursor: default; color: var(--text-tertiary); font-style: italic; }
.an-obj--row:has(.an-obj__main:disabled):hover { background: none; }
.an-obj__main:focus-visible { outline: var(--focus-ring); outline-offset: calc(var(--ring-offset) * -1); }
.an-obj--row .an-obj__icon { width: 18px; height: 20px; background: none; }
.an-obj--row .an-obj__icon svg { width: 16px; height: 16px; }
.an-obj__line { display: flex; align-items: baseline; gap: var(--space-3); min-width: 0; }
.an-obj--row .an-obj__body { flex: 1; }
.an-obj--row .an-obj__title { flex: 0 1 auto; }
.an-obj__prefix { color: var(--text-tertiary); font-weight: var(--weight-regular); }
.an-obj__meta { margin-left: auto; flex: none; font: var(--text-2xs) var(--font-mono); color: var(--text-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.an-obj__snippet { font: var(--type-caption); color: var(--text-secondary); margin-top: 1px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.an-obj__actions { display: flex; align-items: center; gap: 2px; flex: none; padding: 3px var(--space-1) 0 0; opacity: 0; transition: opacity var(--dur-fast) var(--ease-standard); }
.an-obj--row:hover .an-obj__actions, .an-obj--row:focus-within .an-obj__actions, .an-obj__actions:has([aria-expanded="true"]) { opacity: 1; }
@media (hover: none) { .an-obj__actions { opacity: 1; } }
`;
  document.head.appendChild(s);
}

function defaultGlyph(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" fill="none">
      <rect x="3" y="2" width="10" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 6h5M5.5 9h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function rowTitle(title: React.ReactNode): React.ReactNode {
  const parts = typeof title === 'string' ? splitTitlePrefix(title) : null;
  return parts ? <><span className="an-obj__prefix">{parts[0]}</span>{parts[1]}</> : title;
}

export function ObjectChip(props: ObjectChipProps): React.ReactElement {
  const {
    title,
    typeName,
    color,
    icon,
    variant = 'inline',
    snippet,
    meta,
    actions,
    onContextMenu,
    className = '',
    onClick,
    href,
    disabled,
    tooltip,
    objectId,
    peek = false,
  } = props;

  const styleVars = color
    ? ({ '--_solid': `var(--type-${color}-solid)`, '--_soft': `var(--type-${color}-soft)` } as React.CSSProperties)
    : undefined;

  const glyph = <span className="an-obj__icon" aria-hidden="true">{icon || defaultGlyph()}</span>;
  const cls = `an-obj an-obj--${variant} ${className}`.trim();
  // Anchor only when it truly navigates (href); otherwise a real button so the
  // chip stays keyboard-focusable and exposes an accessible role.
  const Comp: React.ElementType = href ? 'a' : 'button';
  const compProps = { 'data-tooltip': peek ? undefined : tooltip, 'aria-description': tooltip, 'data-object': objectId, 'data-peek': peek ? objectId : undefined, ...(href ? { href } : { type: 'button' as const, disabled }) };

  if (variant === 'inline') {
    return (
      <Comp className={cls} style={styleVars} onClick={onClick} {...compProps}>
        {glyph}{title}
      </Comp>
    );
  }

  if (variant === 'row') {
    return (
      <div className={cls} style={styleVars} onContextMenu={onContextMenu}>
        <Comp className="an-obj__main" onClick={onClick} {...compProps}>
          {glyph}
          <span className="an-obj__body">
            <span className="an-obj__line">
              <span className="an-obj__title">{rowTitle(title)}</span>
              {meta ? <span className="an-obj__meta">{meta}</span> : null}
            </span>
            {snippet ? <span className="an-obj__snippet">{snippet}</span> : null}
          </span>
        </Comp>
        {actions ? <span className="an-obj__actions">{actions}</span> : null}
      </div>
    );
  }

  // small
  return (
    <Comp className={cls} style={styleVars} onClick={onClick} {...compProps}>
      {glyph}
      <span className="an-obj__body">
        <span className="an-obj__title">{title}</span>
        {typeName ? <span className="an-obj__type">{typeName}</span> : null}
      </span>
    </Comp>
  );
}
