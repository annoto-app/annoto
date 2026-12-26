import React from 'react';

export interface PropertyRowProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Property name displayed in the key column. */
  label: React.ReactNode;
  /** Optional leading icon for the key. */
  icon?: React.ReactNode;
  /** Placeholder shown when children is empty/null. */
  placeholder?: React.ReactNode;
  /** The value can be changed: it becomes a button (Tab reaches it), and a click on the name does the same. */
  onEdit?: () => void;
  /** Its picker is open. */
  open?: boolean;
  editRef?: React.Ref<HTMLButtonElement>;
  /** Under the value: the Popover its picker lives in. */
  picker?: React.ReactNode;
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
.an-prop__cell { min-width: 0; }
button.an-prop__val { width: calc(100% + 14px); margin: 0 -7px; padding: 2px 7px; border: 0; border-radius: var(--radius-sm); background: none; font: var(--text-sm)/1.5 var(--font-sans); text-align: left; cursor: pointer; transition: var(--transition-colors); }
button.an-prop__val:hover, button.an-prop__val[aria-expanded="true"] { background: var(--surface-hover); }
/* Editing in place: the field's text starts where the value's did, on a row of the same height. */
.an-prop--editing .an-prop__val { margin: 0 -7px; }
.an-prop--editing .an-input-wrap { flex: 1; padding: 0 6px; }
`;
  document.head.appendChild(s);
}

export function PropertyRow(props: PropertyRowProps): React.ReactElement {
  const {
    label,
    icon,
    children,
    placeholder,
    onEdit,
    open,
    editRef,
    picker,
    className = '',
    ...rest
  } = props;

  const isEmpty = children === undefined || children === null || children === '';
  const cls = ['an-prop', className].filter(Boolean).join(' ');
  const keyId = React.useId();
  const valueId = React.useId();
  const valueCls = `an-prop__val ${isEmpty ? 'an-prop__val--placeholder' : ''}`;
  const value = isEmpty ? (placeholder || 'Empty') : children;

  return (
    <div className={cls} data-popover-root={onEdit ? '' : undefined} {...rest}>
      <span className="an-prop__key" id={keyId} onClick={onEdit}>
        {icon ? <span aria-hidden="true" style={{ display: 'inline-flex' }}>{icon}</span> : null}
        {label}
      </span>
      {onEdit ? (
        <span className="an-prop__cell">
          <button ref={editRef} id={valueId} type="button" className={valueCls} aria-labelledby={`${keyId} ${valueId}`}
            aria-haspopup={open === undefined ? undefined : 'dialog'} aria-expanded={open} onClick={onEdit}>
            {value}
          </button>
          {picker}
        </span>
      ) : <span className={valueCls}>{value}</span>}
    </div>
  );
}
