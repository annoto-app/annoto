import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Semantic color. @default "neutral" */
  variant?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'outline';
  /** Leading status dot. @default false */
  dot?: boolean;
  /** Fully rounded. @default false */
  pill?: boolean;
  children: React.ReactNode;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-badge-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-badge-css';
  s.textContent = `
.an-badge {
  display: inline-flex; align-items: center; gap: 5px;
  height: 20px; padding: 0 8px;
  font-size: var(--text-2xs); font-weight: var(--weight-semibold);
  letter-spacing: var(--tracking-wide); border-radius: var(--radius-sm);
  white-space: nowrap; text-transform: none;
}
.an-badge--pill { border-radius: var(--radius-pill); padding: 0 9px; }
.an-badge__dot { width: 6px; height: 6px; border-radius: var(--radius-round); background: currentColor; flex: none; }
.an-badge--neutral { background: var(--surface-sunken); color: var(--text-secondary); }
.an-badge--accent  { background: var(--accent-soft); color: var(--accent); }
.an-badge--success { background: var(--status-success-soft); color: var(--status-success); }
.an-badge--warning { background: var(--status-warning-soft); color: var(--status-warning); }
.an-badge--danger  { background: var(--status-danger-soft); color: var(--status-danger); }
.an-badge--outline { background: transparent; color: var(--text-secondary); box-shadow: inset 0 0 0 1px var(--border-default); }
`;
  document.head.appendChild(s);
}

export function Badge(props: BadgeProps): React.ReactElement {
  const {
    children,
    variant = 'neutral',
    dot = false,
    pill = false,
    className = '',
    ...rest
  } = props;

  const cls = [
    'an-badge',
    `an-badge--${variant}`,
    pill ? 'an-badge--pill' : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <span className={cls} {...rest}>
      {dot ? <span className="an-badge__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
