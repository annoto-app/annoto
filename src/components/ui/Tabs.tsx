import React from 'react';

export interface TabItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  count?: number | string;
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
.an-tabs--segmented { gap: 3px; padding: 3px; background: var(--surface-sunken); border-radius: var(--radius-lg); }

.an-tab {
  display: inline-flex; align-items: center; gap: 6px; border: 0; background: transparent;
  cursor: pointer; font: var(--type-ui-medium); color: var(--text-secondary);
  transition: var(--transition-colors); white-space: nowrap;
}
.an-tab svg { width: 15px; height: 15px; }
.an-tab__count { font-size: var(--text-2xs); color: var(--text-tertiary); font-variant-numeric: tabular-nums; }

.an-tabs--line .an-tab { height: 36px; padding: 0 6px; position: relative; }
.an-tabs--line .an-tab::after { content: ""; position: absolute; left: 6px; right: 6px; bottom: -1px; height: 2px; border-radius: 2px 2px 0 0; background: transparent; transition: background-color var(--dur-fast) var(--ease-standard); }
.an-tabs--line .an-tab:hover { color: var(--text-primary); }
.an-tabs--line .an-tab--active { color: var(--text-primary); }
.an-tabs--line .an-tab--active::after { background: var(--accent); }
.an-tabs--line .an-tab--active .an-tab__count { color: var(--accent); }

.an-tabs--segmented .an-tab { height: 28px; padding: 0 12px; border-radius: var(--radius-md); }
.an-tabs--segmented .an-tab:hover { color: var(--text-primary); }
.an-tabs--segmented .an-tab--active { background: var(--surface-raised); color: var(--text-primary); box-shadow: var(--shadow-xs); }

.an-tab:focus-visible { outline: var(--ring-width) solid var(--border-focus); outline-offset: -2px; border-radius: var(--radius-sm); }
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

  const select = (id: string) => {
    if (!isControlled) setInternal(id);
    onChange?.(id);
  };

  return (
    <div className={`an-tabs an-tabs--${variant} ${className}`} role="tablist" {...rest}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={current === t.id}
          type="button"
          className={`an-tab ${current === t.id ? 'an-tab--active' : ''}`}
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
