import React from 'react';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  hint?: string;
  error?: string;
  size?: 'sm' | 'md' | 'lg';
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-input-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-input-css';
  s.textContent = `
.an-field { display: flex; flex-direction: column; gap: 6px; }
.an-field__label { font: var(--type-ui-medium); color: var(--text-primary); }
.an-field__hint { font: var(--type-caption); color: var(--text-tertiary); }
.an-field__hint--error { color: var(--status-danger); }
.an-input-wrap { display: flex; align-items: center; gap: 8px; background: var(--surface-raised); border: 1px solid var(--border-default); border-radius: var(--radius-lg); padding: 0 12px; height: var(--control-md); transition: var(--transition-colors), box-shadow var(--dur-fast) var(--ease-standard); }
.an-input-wrap:hover { border-color: var(--border-strong); }
.an-input-wrap:focus-within { border-color: var(--border-focus); box-shadow: var(--focus-halo); }
.an-input-wrap--error { border-color: var(--status-danger); }
.an-input-wrap--error:focus-within { box-shadow: 0 0 0 3px var(--status-danger-soft); }
.an-input-wrap--sm { height: var(--control-sm); padding: 0 10px; border-radius: var(--radius-md); } /* as Button sm: 12px on 28px reads as a pill */
.an-input-wrap--lg { height: var(--control-lg); padding: 0 14px; }
.an-input-wrap__icon { display: inline-flex; color: var(--text-tertiary); flex: none; }
.an-input-wrap__icon svg { width: 16px; height: 16px; display: block; }
.an-input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: var(--type-body); font-size: var(--text-sm); color: var(--text-primary); padding: 0; }
.an-input::placeholder { color: var(--text-tertiary); }
.an-input:disabled { cursor: not-allowed; }
.an-input-wrap:has(.an-input:disabled) { opacity: 0.55; background: var(--surface-sunken); }
`;
  document.head.appendChild(s);
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(props, ref): React.ReactElement {
  const { label, hint, error, size = 'md', leadingIcon, trailingIcon, id, className = '', ...rest } = props;
  const reactId = React.useId();
  const inputId = id || reactId;
  // The hint stays beside an error (a length rule must not vanish when it is broken); both describe the field.
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [rest['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;
  const wrapCls = ['an-input-wrap', size !== 'md' ? `an-input-wrap--${size}` : '', error ? 'an-input-wrap--error' : ''].filter(Boolean).join(' ');
  const field = (
    <div className={wrapCls}>
      {leadingIcon ? <span className="an-input-wrap__icon">{leadingIcon}</span> : null}
      <input ref={ref} id={inputId} className={`an-input ${className}`} {...rest} aria-describedby={describedBy}
        aria-invalid={error ? true : rest['aria-invalid']} />
      {trailingIcon ? <span className="an-input-wrap__icon">{trailingIcon}</span> : null}
    </div>
  );
  if (!label && !hint && !error) return field;
  return (
    <div className="an-field">
      {label ? <label className="an-field__label" htmlFor={inputId}>{label}</label> : null}
      {field}
      {hint ? <span id={hintId} className="an-field__hint">{hint}</span> : null}
      {error ? <span id={errorId} className="an-field__hint an-field__hint--error">{error}</span> : null}
    </div>
  );
});
