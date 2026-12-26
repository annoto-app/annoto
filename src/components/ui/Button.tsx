import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  fullWidth?: boolean;
  children?: React.ReactNode;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-button-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-button-css';
  s.textContent = `
.an-btn { --_h: var(--control-md); --_px: 14px; --_fs: var(--text-sm); display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: var(--_h); padding: 0 var(--_px); font-family: var(--font-sans); font-size: var(--_fs); font-weight: var(--weight-medium); line-height: 1; letter-spacing: var(--tracking-snug); border-radius: var(--radius-lg); border: 1px solid transparent; cursor: pointer; user-select: none; white-space: nowrap; transition: var(--transition-colors), box-shadow var(--dur-fast) var(--ease-standard), scale var(--dur-instant) var(--ease-out); }
.an-btn:focus-visible { outline: var(--focus-ring); outline-offset: var(--ring-offset); }
.an-btn:active:not(:disabled) { scale: var(--press-scale); }
.an-btn:disabled { cursor: not-allowed; opacity: 0.45; }
.an-btn--sm { --_h: var(--control-sm); --_px: 10px; --_fs: var(--text-xs); border-radius: var(--radius-md); } /* 12px on a 28px button reads as a pill; small controls share the menu-row and icon-button radius */
.an-btn--lg { --_h: var(--control-lg); --_px: 18px; --_fs: var(--text-base); }
.an-btn--full { width: 100%; }
.an-btn--full:active:not(:disabled) { scale: none; } /* 3% of a whole row is a jump */
.an-btn__icon { display: inline-flex; flex: none; }
.an-btn__icon svg { width: 1em; height: 1em; display: block; }
.an-btn--primary { background: var(--accent); color: var(--accent-on); }
.an-btn--primary:hover:not(:disabled) { background: var(--accent-hover); }
.an-btn--primary:active:not(:disabled) { background: var(--accent-active); }
.an-btn--secondary { background: var(--surface-raised); color: var(--text-primary); border-color: var(--border-default); box-shadow: var(--shadow-xs); }
.an-btn--secondary:hover:not(:disabled) { background: var(--surface-sunken); border-color: var(--border-strong); }
.an-btn--ghost { background: transparent; color: var(--text-secondary); }
.an-btn--ghost:hover:not(:disabled) { background: var(--surface-hover); color: var(--text-primary); }
.an-btn--danger { background: var(--status-danger); color: var(--accent-on); } /* on-colour flips with theme: dark text on dark-mode's lighter red */
.an-btn--danger:hover:not(:disabled) { filter: brightness(0.94); }
`;
  document.head.appendChild(s);
}

export function Button(props: ButtonProps): React.ReactElement {
  const { variant = 'primary', size = 'md', leadingIcon, trailingIcon, fullWidth = false, type = 'button', className = '', children, ...rest } = props;
  const cls = ['an-btn', `an-btn--${variant}`, size !== 'md' ? `an-btn--${size}` : '', fullWidth ? 'an-btn--full' : '', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} {...rest}>
      {leadingIcon ? <span className="an-btn__icon">{leadingIcon}</span> : null}
      {children}
      {trailingIcon ? <span className="an-btn__icon">{trailingIcon}</span> : null}
    </button>
  );
}
