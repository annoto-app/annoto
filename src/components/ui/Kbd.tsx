import React from 'react';

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  /** `sm` sits in a hint row or a toast; `md` beside a label or in a menu row. @default "md" */
  size?: 'sm' | 'md';
  children: React.ReactNode;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-kbd-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-kbd-css';
  s.textContent = `
.an-kbd { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 20px; height: 20px; padding: 0 5px; font: var(--weight-medium) var(--text-2xs)/1 var(--font-mono); color: var(--text-tertiary); background: var(--surface-sunken); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); white-space: nowrap; }
.an-kbd--sm { min-width: 18px; height: 18px; padding: 0 4px; }
`;
  document.head.appendChild(s);
}

/** One key or key combination as a hint chip: every shortcut hint in the app wears this look. */
export function Kbd({ size = 'md', className = '', children, ...rest }: KbdProps): React.ReactElement {
  const cls = ['an-kbd', size === 'sm' ? 'an-kbd--sm' : '', className].filter(Boolean).join(' ');
  return <kbd className={cls} {...rest}>{children}</kbd>;
}
