import React from 'react';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  hint?: string;
  error?: string;
  size?: 'sm' | 'md' | 'lg';
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

/** A boxed field for more than one line, with the Input's label, hint and error. */
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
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
/* The Input's box, edge, hover and focus, over several lines. */
.an-textarea { display: block; width: 100%; padding: var(--space-2) var(--space-3); resize: vertical; background: var(--surface-raised); border: 1px solid var(--border-default); border-radius: var(--radius-lg); font: var(--type-body); font-size: var(--text-sm); color: var(--text-primary); transition: var(--transition-colors), box-shadow var(--dur-fast) var(--ease-standard); }
.an-textarea:hover { border-color: var(--border-strong); }
.an-textarea:focus { outline: none; border-color: var(--border-focus); box-shadow: var(--focus-halo); }
.an-textarea::placeholder { color: var(--text-tertiary); }
.an-textarea[aria-invalid="true"] { border-color: var(--status-danger); }
.an-textarea[aria-invalid="true"]:focus { box-shadow: 0 0 0 3px var(--status-danger-soft); }
.an-textarea:disabled { opacity: 0.55; background: var(--surface-sunken); cursor: not-allowed; }
`;
  document.head.appendChild(s);
}

interface FieldText { label?: string; hint?: string; error?: string }

/** The field's id (the caller's or a new one) and what describes it: its own aria-describedby, the hint, the error. */
function useFieldIds(id: string | undefined, { hint, error }: FieldText, ownDescribedBy: string | undefined) {
  const reactId = React.useId();
  const fieldId = id || reactId;
  // The hint stays beside an error (a length rule must not vanish when it is broken); both describe the field.
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [ownDescribedBy, hintId, errorId].filter(Boolean).join(' ') || undefined;
  return { fieldId, hintId, errorId, describedBy };
}

/** The label above the field and the hint and error under it; just the field when it has none of them. */
function withFieldText(field: React.ReactElement, { label, hint, error }: FieldText, ids: ReturnType<typeof useFieldIds>): React.ReactElement {
  if (!label && !hint && !error) return field;
  return (
    <div className="an-field">
      {label ? <label className="an-field__label" htmlFor={ids.fieldId}>{label}</label> : null}
      {field}
      {hint ? <span id={ids.hintId} className="an-field__hint">{hint}</span> : null}
      {error ? <span id={ids.errorId} className="an-field__hint an-field__hint--error">{error}</span> : null}
    </div>
  );
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(props, ref): React.ReactElement {
  const { label, hint, error, size = 'md', leadingIcon, trailingIcon, id, className = '', ...rest } = props;
  const ids = useFieldIds(id, { hint, error }, rest['aria-describedby']);
  const { fieldId: inputId, describedBy } = ids;
  const wrapCls = ['an-input-wrap', size !== 'md' ? `an-input-wrap--${size}` : '', error ? 'an-input-wrap--error' : ''].filter(Boolean).join(' ');
  const field = (
    <div className={wrapCls}>
      {leadingIcon ? <span className="an-input-wrap__icon">{leadingIcon}</span> : null}
      <input ref={ref} id={inputId} className={`an-input ${className}`} {...rest} aria-describedby={describedBy}
        aria-invalid={error ? true : rest['aria-invalid']} />
      {trailingIcon ? <span className="an-input-wrap__icon">{trailingIcon}</span> : null}
    </div>
  );
  return withFieldText(field, { label, hint, error }, ids);
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(props, ref): React.ReactElement {
  const { label, hint, error, id, className = '', ...rest } = props;
  const ids = useFieldIds(id, { hint, error }, rest['aria-describedby']);
  const field = (
    <textarea ref={ref} id={ids.fieldId} className={`an-textarea ${className}`.trim()} {...rest} aria-describedby={ids.describedBy}
      aria-invalid={error ? true : rest['aria-invalid']} />
  );
  return withFieldText(field, { label, hint, error }, ids);
});
