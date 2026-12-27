import type { CSSProperties, ReactElement } from 'react';
import type { TodoProgress } from '../../lib/tasks/progress';

/** How much is done: a ring that fills, and closes in a tick. Drawn only; what it stands in says it in words. */
export function ProgressRing({ done, total }: TodoProgress): ReactElement {
  return (
    <svg className="ring" viewBox="0 0 18 18" aria-hidden="true" data-full={done === total || undefined} style={{ '--part': done / total } as CSSProperties}>
      <circle cx="9" cy="9" r="7" />
      <circle className="ring__part" cx="9" cy="9" r="7" pathLength="1" />
      <path className="ring__tick" d="M5.8 9.3 8.1 11.5 12.3 6.8" pathLength="1" />
    </svg>
  );
}
