import React from 'react';

export interface PropertyRowProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Property name displayed in the key column. */
  label: React.ReactNode;
  /** Optional leading icon for the key. */
  icon?: React.ReactNode;
  /** Placeholder shown when children is empty/null. */
  placeholder?: React.ReactNode;
  /** Adds hover affordance for inline edit. @default false */
  editable?: boolean;
  children?: React.ReactNode;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-property-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-property-css';
  s.textContent = `
.an-prop {
  display: grid; grid-template-columns: 140px 1fr; align-items: start; gap: 12px;
  min-height: 30px; padding: 3px 0; font-family: var(--font-sans);
}
.an-prop__key { display: inline-flex; align-items: center; gap: 7px; height: 24px; color: var(--text-tertiary); font-size: var(--text-sm); user-select: none; }
.an-prop__key svg { width: 14px; height: 14px; flex: none; }
.an-prop__val { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; min-height: 24px; font-size: var(--text-sm); color: var(--text-primary); line-height: 1.5; }
.an-prop__val--placeholder { color: var(--text-tertiary); }
.an-prop--inline-edit .an-prop__val { padding: 2px 7px; margin: 0 -7px; border-radius: var(--radius-sm); cursor: text; transition: var(--transition-colors); }
.an-prop--inline-edit .an-prop__val:hover { background: var(--surface-hover); }
`;
  document.head.appendChild(s);
}

export function PropertyRow(props: PropertyRowProps): React.ReactElement {
  const {
    label,
    icon,
    children,
    placeholder,
    editable = false,
    className = '',
    ...rest
  } = props;

  const isEmpty = children === undefined || children === null || children === '';
  const cls = ['an-prop', editable ? 'an-prop--inline-edit' : '', className]
    .filter(Boolean).join(' ');

  return (
    <div className={cls} {...rest}>
      <span className="an-prop__key">
        {icon ? <span aria-hidden="true" style={{ display: 'inline-flex' }}>{icon}</span> : null}
        {label}
      </span>
      <span className={`an-prop__val ${isEmpty ? 'an-prop__val--placeholder' : ''}`}>
        {isEmpty ? (placeholder || 'Empty') : children}
      </span>
    </div>
  );
}
