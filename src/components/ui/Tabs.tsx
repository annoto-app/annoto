import React from 'react';
import { useSlidingMark } from './useSlidingMark';

export interface TabItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  count?: number | string;
  /** The tooltip's text, with `shortcut` beside it ("Week", "W"). */
  tooltip?: string;
  shortcut?: string;
}

export interface TabsProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'> {
  tabs: TabItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
  variant?: 'line' | 'segmented';
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-tabs-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-tabs-css';
  s.textContent = `
.an-tabs { display: flex; align-items: center; gap: 2px; }
.an-tabs--line { gap: 4px; box-shadow: inset 0 -1px 0 var(--border-default); }
.an-tabs--segmented { isolation: isolate; gap: 3px; padding: 3px; background: var(--surface-sunken); border-radius: var(--radius-lg); }

.an-tab {
  display: inline-flex; align-items: center; gap: 6px; border: 0; background: transparent;
  cursor: pointer; font: var(--type-ui-medium); color: var(--text-secondary);
  transition: var(--transition-colors); white-space: nowrap;
}
.an-tab svg { width: 15px; height: 15px; }
.an-tab__count { font-size: var(--text-2xs); color: var(--text-tertiary); font-variant-numeric: tabular-nums; }

.an-tabs--line .an-tab { height: 36px; padding: 0 6px; position: relative; }
.an-tabs--line .an-tab::after { content: ""; position: absolute; left: 6px; right: 6px; bottom: -1px; height: 2px; border-radius: 2px 2px 0 0; }
.an-tabs--line .an-tab:hover { color: var(--text-primary); }
.an-tabs--line .an-tab--active { color: var(--text-primary); }
.an-tabs--line .an-tab--active::after { background: var(--accent); }
.an-tabs--line .an-tab--active .an-tab__count { color: var(--accent); }

.an-tabs--segmented .an-tab { position: relative; height: 28px; padding: 0 12px; border-radius: var(--radius-md); }
.an-tabs--segmented .an-tab:hover { color: var(--text-primary); }
.an-tabs--segmented .an-tab--active { color: var(--text-primary); }
/* The fill is under every label of the row (hence the row's isolation), so it never covers one on its way. */
.an-tabs--segmented .an-tab--active::before { content: ""; position: absolute; inset: 0; z-index: -1; border-radius: inherit; background: var(--surface-raised); box-shadow: var(--shadow-xs); }

.an-tab:focus-visible { outline: var(--focus-ring); outline-offset: -2px; border-radius: var(--radius-sm); }
`;
  document.head.appendChild(s);
}

export function Tabs(props: TabsProps): React.ReactElement {
  const {
    tabs = [],
    value,
    defaultValue,
    onChange,
    variant = 'line',
    className = '',
    ...rest
  } = props;

  const isControlled = value !== undefined;
  const [internal, setInternal] = React.useState(defaultValue ?? (tabs[0] && tabs[0].id));
  const current = isControlled ? value : internal;

  const row = useSlidingMark<HTMLDivElement>(current, '.an-tab--active', variant === 'line' ? '::after' : '::before');

  const select = (id: string) => {
    if (!isControlled) setInternal(id);
    onChange?.(id);
  };

  // WAI-ARIA tabs: one Tab stop; the arrow keys (and Home/End) move the selection and the focus.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    rest.onKeyDown?.(e);
    const at = tabs.findIndex((t) => t.id === current);
    const last = tabs.length - 1;
    const next = e.key === 'ArrowRight' ? (at >= last ? 0 : at + 1)
      : e.key === 'ArrowLeft' ? (at <= 0 ? last : at - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : -1;
    if (next < 0 || e.defaultPrevented) return;
    e.preventDefault();
    select(tabs[next].id);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div ref={row} className={`an-tabs an-tabs--${variant} ${className}`} role="tablist" {...rest} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={current === t.id}
          tabIndex={current === t.id ? 0 : -1}
          type="button"
          className={`an-tab ${current === t.id ? 'an-tab--active' : ''}`}
          data-tooltip={t.tooltip}
          data-tooltip-kbd={t.shortcut}
          onClick={() => select(t.id)}
        >
          {t.icon ? <span style={{ display: 'inline-flex' }}>{t.icon}</span> : null}
          {t.label}
          {t.count !== undefined && t.count !== null ? <span className="an-tab__count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
