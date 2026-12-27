import React from 'react';

export interface CheckboxProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  label?: React.ReactNode;
  strikeOnCheck?: boolean;
  indeterminate?: boolean;
  /** Drawn in place of the box. */
  mark?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-checkbox-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-checkbox-css';
  s.textContent = `
.an-check { display: inline-flex; align-items: flex-start; gap: 9px; cursor: pointer; user-select: none; font: var(--type-ui); color: var(--text-primary); }
.an-check__box { width: 18px; height: 18px; flex: none; border-radius: var(--radius-sm); margin-top: 1px; border: 1.5px solid var(--border-strong); background: var(--surface-raised); display: inline-flex; align-items: center; justify-content: center; transition: var(--transition-colors), transform var(--dur-instant) var(--ease-out); }
.an-check__box svg { width: 12px; height: 12px; opacity: 0; transition: opacity var(--dur-instant) var(--ease-out); color: var(--accent-on); }
.an-check__box path { stroke-dasharray: 12; stroke-dashoffset: 12; transition: stroke-dashoffset var(--motion-enter); } /* the mark draws itself; 12 ≈ its length */
.an-check input { position: absolute; opacity: 0; width: 0; height: 0; }
.an-check__mark { display: inline-flex; flex: none; margin-top: 1px; border-radius: 50%; }
.an-check:hover .an-check__box { border-color: var(--accent); }
.an-check input:focus-visible + :is(.an-check__box, .an-check__mark) { outline: var(--focus-ring); outline-offset: var(--ring-offset); }
.an-check input:checked + .an-check__box { background: var(--accent); border-color: var(--accent); }
.an-check input:checked + .an-check__box svg { opacity: 1; }
.an-check input:checked + .an-check__box path, .an-check--ind .an-check__box path { stroke-dashoffset: 0; }
.an-check--ind .an-check__box { background: var(--accent); border-color: var(--accent); }
.an-check--ind .an-check__box svg { opacity: 1; }
.an-check--done .an-check__label { color: var(--text-tertiary); text-decoration: line-through; }
.an-check[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
.an-tri { display: flex; min-width: 0; }
`;
  document.head.appendChild(s);
}

export function Checkbox(props: CheckboxProps): React.ReactElement {
  const { checked, defaultChecked, onChange, disabled = false, label, strikeOnCheck = false, indeterminate = false, mark, className = '', ...rest } = props;
  const isControlled = checked !== undefined;
  const [internal, setInternal] = React.useState(!!defaultChecked);
  const isChecked = isControlled ? checked : internal;
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = !!indeterminate;
    }
  }, [indeterminate]);

  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isControlled) setInternal(e.target.checked);
    onChange?.(e);
  };
  const cls = [
    'an-check',
    indeterminate ? 'an-check--ind' : '',
    strikeOnCheck && isChecked && !indeterminate ? 'an-check--done' : '',
    className,
  ].filter(Boolean).join(' ');
  return (
    <label className={cls} aria-disabled={disabled || undefined}>
      <input
        ref={inputRef}
        type="checkbox"
        checked={isChecked}
        onChange={handle}
        disabled={disabled}
        aria-checked={indeterminate ? 'mixed' : isChecked}
        {...rest}
      />
      {mark ? <span className="an-check__mark" aria-hidden="true">{mark}</span> : (
        <span className="an-check__box" aria-hidden="true">
          {indeterminate ? (
            <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2 6h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2 6.2 4.6 9 10 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
      )}
      {label ? <span className="an-check__label">{label}</span> : null}
    </label>
  );
}
