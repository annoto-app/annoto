import React from 'react';

export type TypeColor =
  | 'slate' | 'blue' | 'indigo' | 'violet' | 'magenta'
  | 'red' | 'orange' | 'amber' | 'green' | 'teal';

export interface TagProps {
  /** Tag text (without the leading #). */
  label: React.ReactNode;
  /** Object-type color key — tints text + background. Defaults to neutral. */
  color?: TypeColor;
  /** @default "md" */
  size?: 'md' | 'lg';
  /** Show the leading "#". @default true */
  hash?: boolean;
  /** Renders a remove (×) affordance and fires this on click. */
  onRemove?: (e: React.MouseEvent) => void;
  /** Accessible label for the remove affordance. @default "Remove tag" */
  removeLabel?: string;
  /** Makes the whole tag a button. */
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
}

const TYPE_COLORS = ['slate', 'blue', 'indigo', 'violet', 'magenta', 'red', 'orange', 'amber', 'green', 'teal'];

if (typeof document !== 'undefined' && !document.getElementById('annoto-tag-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-tag-css';
  s.textContent = `
.an-tag {
  display: inline-flex; align-items: center; gap: 4px;
  height: 22px; padding: 0 8px;
  font: var(--type-caption); font-weight: var(--weight-medium);
  color: var(--_solid, var(--text-secondary));
  background: var(--_soft, var(--surface-sunken));
  border-radius: var(--radius-pill); white-space: nowrap;
  transition: var(--transition-colors);
}
.an-tag--button { cursor: pointer; border: 0; }
.an-tag--button:hover { filter: brightness(0.97) saturate(1.05); }
.an-tag__main { all: unset; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.an-tag__main:focus-visible { outline: var(--focus-ring); outline-offset: var(--ring-offset); border-radius: var(--radius-pill); }
.an-tag__hash { opacity: 0.6; font-weight: var(--weight-semibold); }
.an-tag--lg { height: 26px; padding: 0 11px; font-size: var(--text-sm); }
.an-tag__remove {
  display: inline-flex; margin-right: -3px; margin-left: 1px;
  border: 0; background: transparent; color: inherit; cursor: pointer;
  border-radius: var(--radius-round); padding: 2px; opacity: 0.65;
}
.an-tag__remove:hover { opacity: 1; background: var(--surface-active); }
.an-tag__remove svg { width: 10px; height: 10px; display: block; }
`;
  document.head.appendChild(s);
}

export function Tag(props: TagProps): React.ReactElement {
  const {
    label,
    color,
    size = 'md',
    onRemove,
    removeLabel = 'Remove tag',
    hash = true,
    className = '',
    onClick,
    ...rest
  } = props;

  const styleVars = color && TYPE_COLORS.includes(color)
    ? { '--_solid': `var(--type-${color}-solid)`, '--_soft': `var(--type-${color}-soft)` } as React.CSSProperties
    : undefined;

  const cls = [
    'an-tag',
    size === 'lg' ? 'an-tag--lg' : '',
    onClick ? 'an-tag--button' : '',
    className,
  ].filter(Boolean).join(' ');

  const body = <>{hash ? <span className="an-tag__hash">#</span> : null}{label}</>;
  const remove = onRemove ? (
    <button type="button" className="an-tag__remove" aria-label={removeLabel}
      onClick={(e) => { e.stopPropagation(); onRemove(e); }}>
      <svg viewBox="0 0 10 10" fill="none">
        <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </button>
  ) : null;
  // Clickable and removable: two sibling buttons in one pill (a button may not hold a button).
  if (onClick && remove) {
    return (
      <span className={cls} style={styleVars} {...rest as React.HTMLAttributes<HTMLElement>}>
        <button type="button" className="an-tag__main" onClick={onClick}>{body}</button>
        {remove}
      </span>
    );
  }
  const Comp = onClick ? 'button' : 'span';
  return (
    <Comp className={cls} style={styleVars} onClick={onClick} type={onClick ? 'button' : undefined} {...rest as React.HTMLAttributes<HTMLElement>}>
      {body}
      {remove}
    </Comp>
  );
}
