import { useEffect, useState, type ReactElement, type ReactNode } from 'react';

/** Matches --dur-fast: how long the content stays mounted while it folds away. */
export const COLLAPSE_MS = 140;

if (typeof document !== 'undefined' && !document.getElementById('annoto-collapse-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-collapse-css';
  s.textContent = `
.an-collapse {
  display: grid; grid-template-rows: 0fr; opacity: 0;
  transition: grid-template-rows var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.an-collapse--open { grid-template-rows: 1fr; opacity: 1; }
@starting-style { .an-collapse--enter { grid-template-rows: 0fr; opacity: 0; } }
/* The fold clips vertically only (clip, unlike hidden, leaves x visible without scrollbars);
   4px of block padding inside the clip keeps focus rings whole. min-width 0: a long nowrap
   title would else widen the grid track past the sidebar and push row actions out of view. */
.an-collapse > div { min-height: 0; min-width: 0; overflow-x: visible; overflow-y: clip; padding-block: 4px; margin-block: -4px; }
`;
  document.head.appendChild(s);
}

interface CollapseProps {
  open: boolean;
  children: ReactNode;
}

/**
 * Folds its content open and closed. Closed content is not rendered, so a long
 * collapsed list costs nothing; while folding away it stays mounted (inert) for
 * COLLAPSE_MS. Content already open at mount appears without the animation.
 */
export function Collapse({ open, children }: CollapseProps): ReactElement | null {
  const [shown, setShown] = useState(open);
  // Set when the content mounts by opening (not when it was open from the start).
  const [entered, setEntered] = useState(false);
  if (open && !shown) {
    setShown(true);
    setEntered(true);
  }

  useEffect(() => {
    if (open) return undefined;
    const t = setTimeout(() => setShown(false), COLLAPSE_MS);
    return () => clearTimeout(t);
  }, [open]);

  if (!shown) return null;
  const cls = ['an-collapse', open && 'an-collapse--open', entered && 'an-collapse--enter'].filter(Boolean).join(' ');
  return (
    <div className={cls} inert={!open}>
      <div>{children}</div>
    </div>
  );
}
