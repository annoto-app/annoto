import React from 'react';

export interface SwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  label?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-switch-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-switch-css';
  s.textContent = `
.an-switch { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; font: var(--type-ui); color: var(--text-primary); }
.an-switch__track { position: relative; width: 34px; height: 20px; flex: none; border-radius: var(--radius-pill); background: var(--neutral-300); transition: background-color var(--dur-base) var(--ease-out); }
.an-switch__thumb { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: var(--radius-round); background: var(--neutral-0); box-shadow: var(--shadow-sm); transition: transform var(--dur-base) var(--ease-out); }
.an-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.an-switch input:checked + .an-switch__track { background: var(--accent); }
.an-switch input:checked + .an-switch__track .an-switch__thumb { transform: translateX(14px); }
.an-switch input:focus-visible + .an-switch__track { outline: var(--ring-width) solid var(--border-focus); outline-offset: var(--ring-offset); }
.an-switch[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
`;
  document.head.appendChild(s);
}

export function Switch(props: SwitchProps): React.ReactElement {
  const { checked, defaultChecked, onChange, disabled = false, label, className = '', ...rest } = props;
  const isControlled = checked !== undefined;
  const [internal, setInternal] = React.useState(!!defaultChecked);
  const isChecked = isControlled ? checked : internal;
  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isControlled) setInternal(e.target.checked);
    onChange?.(e);
  };
  return (
    <label className={`an-switch ${className}`} aria-disabled={disabled || undefined}>
      <input type="checkbox" role="switch" checked={isChecked} onChange={handle} disabled={disabled} {...rest} />
      <span className="an-switch__track"><span className="an-switch__thumb" /></span>
      {label ? <span className="an-switch__label">{label}</span> : null}
    </label>
  );
}
