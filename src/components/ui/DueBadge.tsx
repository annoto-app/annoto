import type { ReactElement } from 'react';
import { Badge } from './Badge';
import { dueTone, formatDueLabel, type DueTone } from '../../lib/tasks/format';

const VARIANT: Record<DueTone, 'danger' | 'accent' | 'neutral'> = { overdue: 'danger', today: 'accent', upcoming: 'neutral' };

/** A task's due day with one look everywhere: red when late, accent today, quiet later —
 *  and always quiet once the task is done (a finished task is never late). */
export function DueBadge({ due, today, done = false }: { due: string | null; today: string; done?: boolean }): ReactElement | null {
  if (!due) return null;
  return <Badge variant={done ? 'neutral' : VARIANT[dueTone(due, today)]} pill>{formatDueLabel(due, today)}</Badge>;
}
