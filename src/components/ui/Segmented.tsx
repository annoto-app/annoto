import React from 'react';
import { useSlidingMark } from './useSlidingMark';

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
}

export interface SegmentedProps<T extends string> {
  /** Radio group name: unique on the page. */
  name: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  className?: string;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-segmented-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-segmented-css';
  s.textContent = `
.an-seg { isolation: isolate; display: inline-flex; gap: 2px; padding: 2px; border-radius: var(--radius-md); background: var(--surface-sunken); }
.an-seg__opt { position: relative; display: inline-flex; align-items: center; height: 26px; padding: 0 var(--space-3); border-radius: var(--radius-sm); font: var(--weight-medium) var(--text-xs) var(--font-sans); color: var(--text-secondary); cursor: pointer; white-space: nowrap; transition: var(--transition-colors); }
.an-seg__opt:hover { color: var(--text-primary); }
.an-seg__opt input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
.an-seg__opt:has(input:checked) { color: var(--text-primary); }
/* The fill is under every label of the row (hence the row's isolation), so it never covers one on its way. */
.an-seg__opt:has(input:checked)::before { content: ""; position: absolute; inset: 0; z-index: -1; border-radius: inherit; background: var(--surface-raised); box-shadow: var(--shadow-sm); }
.an-seg__opt:has(input:focus-visible) { outline: var(--focus-ring); outline-offset: 1px; }
`;
  document.head.appendChild(s);
}

/**
 * One choice out of a few, shown side by side (theme, import mode, AND/OR). Native radios underneath,
 * so the arrow keys move the choice and a screen reader hears a radio group.
 */
export function Segmented<T extends string>({ name, value, options, onChange, className = '', ...aria }: SegmentedProps<T>): React.ReactElement {
  const row = useSlidingMark<HTMLDivElement>(value, '.an-seg__opt:has(input:checked)', '::before');
  return (
    <div ref={row} className={['an-seg', className].filter(Boolean).join(' ')} role="radiogroup" {...aria}>
      {options.map((o) => (
        <label key={o.value} className="an-seg__opt">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}
