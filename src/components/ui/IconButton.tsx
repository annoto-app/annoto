import React from 'react';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  solid?: boolean;
  label: string;
  /** Shown beside the label in the tooltip, e.g. "⌘L". */
  shortcut?: string;
  children: React.ReactNode;
  ref?: React.Ref<HTMLButtonElement>;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-iconbutton-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-iconbutton-css';
  s.textContent = `
.an-iconbtn { --_s: 32px; display: inline-flex; align-items: center; justify-content: center; width: var(--_s); height: var(--_s); padding: 0; border-radius: var(--radius-md); border: 1px solid transparent; background: transparent; color: var(--text-secondary); cursor: pointer; transition: var(--transition-colors), transform var(--dur-instant) var(--ease-out); }
.an-iconbtn svg { width: 18px; height: 18px; display: block; }
.an-iconbtn--sm { --_s: 26px; } .an-iconbtn--sm svg { width: 15px; height: 15px; }
.an-iconbtn--lg { --_s: 38px; } .an-iconbtn--lg svg { width: 20px; height: 20px; }
.an-iconbtn:hover:not(:disabled) { background: var(--surface-hover); color: var(--text-primary); }
.an-iconbtn:active:not(:disabled) { background: var(--surface-active); transform: translateY(0.5px); }
.an-iconbtn:focus-visible { outline: var(--focus-ring); outline-offset: var(--ring-offset); }
.an-iconbtn:disabled { opacity: 0.4; cursor: not-allowed; }
.an-iconbtn--active { background: var(--accent-soft); color: var(--accent); }
.an-iconbtn--active:hover:not(:disabled) { background: var(--accent-soft); }
.an-iconbtn--solid { background: var(--surface-raised); border-color: var(--border-default); box-shadow: var(--shadow-xs); color: var(--text-primary); }
.an-iconbtn--solid:hover:not(:disabled) { background: var(--surface-sunken); }
`;
  document.head.appendChild(s);
}

export function IconButton(props: IconButtonProps): React.ReactElement {
  const { size = 'md', active = false, solid = false, label, shortcut, className = '', children, ...rest } = props;
  const cls = ['an-iconbtn', size !== 'md' ? `an-iconbtn--${size}` : '', active ? 'an-iconbtn--active' : '', solid ? 'an-iconbtn--solid' : '', className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} aria-label={label} data-tooltip={label} data-tooltip-kbd={shortcut} {...rest}>
      {children}
    </button>
  );
}
