import React from 'react';
import { ChevronDown } from '../../lib/icons/ui';

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  /** sm 28px (inside a row of controls), md 34px (a form field); the heights a Button and an Input share. */
  size?: 'sm' | 'md';
  /** Classes for the wrapper (width, flex); the <select> itself keeps the primitive's look. */
  className?: string;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-select-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-select-css';
  s.textContent = `
.an-select { position: relative; display: inline-flex; min-width: 0; max-width: 100%; }
.an-select__el { appearance: none; -webkit-appearance: none; width: 100%; min-width: 0; height: var(--control-md); margin: 0; padding: 0 32px 0 12px; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--surface-raised); font: var(--type-ui); color: var(--text-primary); text-overflow: ellipsis; cursor: pointer; transition: var(--transition-colors), box-shadow var(--dur-fast) var(--ease-standard); }
.an-select__el:hover:not(:disabled) { border-color: var(--border-strong); }
.an-select__el:focus { outline: none; }
.an-select__el:focus-visible { border-color: var(--border-focus); box-shadow: var(--focus-halo); }
.an-select__el:disabled { opacity: 0.55; background: var(--surface-sunken); cursor: not-allowed; }
.an-select__chev { position: absolute; top: 50%; right: 10px; width: 14px; height: 14px; margin-top: -7px; color: var(--text-tertiary); pointer-events: none; }
.an-select--sm .an-select__el { height: var(--control-sm); padding: 0 28px 0 10px; border-radius: var(--radius-md); }
.an-select--sm .an-select__chev { right: 8px; }
`;
  document.head.appendChild(s);
}

/**
 * One of a list, in a native <select> (the system picker, keyboard and screen readers come with it), drawn like the
 * Input and Button beside it: same heights, edge, radius and focus halo, and a design-system chevron.
 */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(props, ref): React.ReactElement {
  const { size = 'md', className = '', children, ...rest } = props;
  return (
    <span className={['an-select', size === 'sm' ? 'an-select--sm' : '', className].filter(Boolean).join(' ')}>
      <select ref={ref} className="an-select__el" {...rest}>{children}</select>
      <ChevronDown size={14} className="an-select__chev" aria-hidden="true" />
    </span>
  );
});
