import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  /** Inner padding. @default "md" */
  padding?: 'none' | 'sm' | 'md' | 'lg';
  /** Shadow treatment. @default "default" */
  elevation?: 'flat' | 'default' | 'raised';
  /** Hover/press affordances for clickable cards. @default false */
  interactive?: boolean;
  /** Optional cover image URL rendered flush to the top edge. */
  cover?: string;
  /** Override the rendered element (defaults to <a> when href is set, else <div>). */
  as?: React.ElementType;
  href?: string;
  /** Forwarded to the root element (useful when as="button"). */
  type?: string;
  children: React.ReactNode;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-card-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-card-css';
  s.textContent = `
.an-card {
  display: block; background: var(--surface-raised);
  border: 1px solid var(--border-default); border-radius: var(--radius-lg);
  box-shadow: var(--shadow-xs); color: inherit; text-decoration: none;
  transition: var(--transition-colors), box-shadow var(--dur-fast) var(--ease-standard), transform var(--dur-base) var(--ease-out);
}
.an-card--pad-none { padding: 0; }
.an-card--pad-sm { padding: 12px; }
.an-card--pad-md { padding: 16px; }
.an-card--pad-lg { padding: 22px; }
.an-card--flat { box-shadow: none; }
.an-card--raised { box-shadow: var(--shadow-md); border-color: var(--border-subtle); }
.an-card--interactive { cursor: pointer; }
.an-card--interactive:hover { border-color: var(--border-strong); box-shadow: var(--shadow-md); }
.an-card--interactive:active { transform: translateY(0.5px); }
.an-card__cover { display: block; width: 100%; aspect-ratio: 16/7; object-fit: cover; border-radius: var(--radius-lg) var(--radius-lg) 0 0; background: var(--surface-sunken); }
.an-card--has-cover { padding: 0; overflow: hidden; }
.an-card--has-cover .an-card__body { padding: var(--space-4); }
`;
  document.head.appendChild(s);
}

export function Card(props: CardProps): React.ReactElement {
  const {
    children,
    padding = 'md',
    elevation = 'default',
    interactive = false,
    cover,
    className = '',
    as,
    ...rest
  } = props;

  const Comp: React.ElementType = as || (rest.href ? 'a' : 'div');
  const cls = [
    'an-card',
    `an-card--pad-${padding}`,
    elevation === 'flat' ? 'an-card--flat' : '',
    elevation === 'raised' ? 'an-card--raised' : '',
    interactive ? 'an-card--interactive' : '',
    cover ? 'an-card--has-cover' : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <Comp className={cls} {...rest}>
      {cover ? <img className="an-card__cover" src={cover} alt="" /> : null}
      <div className="an-card__body">{children}</div>
    </Comp>
  );
}
