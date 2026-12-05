import React from 'react';
import type { TypeColor } from './Tag';

export interface ObjectChipProps {
  /** The referenced object's title. */
  title: React.ReactNode;
  /** Object-type display name (shown in card variants), e.g. "Project". */
  typeName?: string;
  /** Object-type color key — drives icon tint & accent. */
  color?: TypeColor;
  /** Type icon node. Falls back to a generic page glyph. */
  icon?: React.ReactNode;
  /** Reference presentation. @default "inline" */
  variant?: 'inline' | 'small' | 'wide';
  /** Body snippet for the wide card variant. */
  snippet?: React.ReactNode;
  onClick?: (e: React.MouseEvent) => void;
  href?: string;
  /** Inert state (e.g. a dangling/missing reference). Button variant only. */
  disabled?: boolean;
  /** Hover text, e.g. the real title of a link shown under an alias. */
  tooltip?: string;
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

/* wide card */
.an-obj--wide {
  display: flex; align-items: stretch; gap: 0; cursor: pointer; overflow: hidden;
  border-radius: var(--radius-lg); background: var(--surface-raised);
  border: 1px solid var(--border-default); box-shadow: var(--shadow-xs);
  transition: var(--transition-colors), box-shadow var(--dur-fast) var(--ease-standard);
  max-width: 420px; text-align: left; /* a button centres its text by default */
}
.an-obj--wide:hover { border-color: var(--border-strong); box-shadow: var(--shadow-md); }
.an-obj--wide .an-obj__accent { width: 4px; flex: none; background: var(--_solid); }
.an-obj--wide .an-obj__inner { display: flex; gap: 12px; padding: 13px 15px; align-items: flex-start; min-width: 0; }
.an-obj--wide .an-obj__icon { width: 34px; height: 34px; border-radius: var(--radius-md); }
.an-obj--wide .an-obj__title { font: var(--type-h4); white-space: normal; }
.an-obj__snippet { font: var(--type-caption); color: var(--text-secondary); margin-top: 3px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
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

export function ObjectChip(props: ObjectChipProps): React.ReactElement {
  const {
    title,
    typeName,
    color,
    icon,
    variant = 'inline',
    snippet,
    className = '',
    onClick,
    href,
    disabled,
    tooltip,
  } = props;

  const styleVars = color
    ? ({ '--_solid': `var(--type-${color}-solid)`, '--_soft': `var(--type-${color}-soft)` } as React.CSSProperties)
    : undefined;

  const glyph = <span className="an-obj__icon" aria-hidden="true">{icon || defaultGlyph()}</span>;
  const cls = `an-obj an-obj--${variant} ${className}`.trim();
  // Anchor only when it truly navigates (href); otherwise a real button so the
  // chip stays keyboard-focusable and exposes an accessible role.
  const Comp: React.ElementType = href ? 'a' : 'button';
  const compProps = { 'data-tooltip': tooltip, 'aria-description': tooltip, ...(href ? { href } : { type: 'button' as const, disabled }) };

  if (variant === 'inline') {
    return (
      <Comp className={cls} style={styleVars} onClick={onClick} {...compProps}>
        {glyph}{title}
      </Comp>
    );
  }

  if (variant === 'wide') {
    return (
      <Comp className={cls} style={styleVars} onClick={onClick} {...compProps}>
        <span className="an-obj__accent" />
        <span className="an-obj__inner">
          {glyph}
          <span className="an-obj__body">
            {typeName ? <span className="an-obj__type">{typeName}</span> : null}
            <span className="an-obj__title">{title}</span>
            {snippet ? <span className="an-obj__snippet">{snippet}</span> : null}
          </span>
        </span>
      </Comp>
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
