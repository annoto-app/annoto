import type { KeyboardEvent, ReactElement, ReactNode } from 'react';

/** The row a key moves to among `count` rows; null for keys the list leaves alone. */
function target(key: string, current: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown': return Math.min(current + 1, count - 1);
    case 'ArrowUp': return Math.max(current - 1, 0);
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/** Arrow keys, Home and End move between the rows of a list of objects; Tab still walks every button. */
function moveBetweenRows(e: KeyboardEvent<HTMLElement>): void {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.an-obj__main')];
  const current = rows.indexOf(e.target as HTMLElement);
  if (current < 0) return;
  const next = target(e.key, current, rows.length);
  if (next === null) return;
  e.preventDefault();
  rows[next].focus();
}

interface Props {
  children: ReactNode;
  className?: string;
  'aria-label'?: string;
}

/** A list of object rows (`<li>` children holding `ObjectRefChip variant="row"`), moved through with the arrow keys. */
export function ObjectRefList({ children, className = '', ...rest }: Props): ReactElement {
  return (
    <ul className={`obj-rows ${className}`.trim()} onKeyDown={moveBetweenRows} {...rest}>
      {children}
    </ul>
  );
}
