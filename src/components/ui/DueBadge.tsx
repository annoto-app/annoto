import type { ReactElement } from 'react';
import { Badge } from './Badge';
import { DsIcon } from '../../lib/icons/DsIcon';
import { dueTone, formatDueLabel, type DueTone } from '../../lib/tasks/format';
import { describeRule, parseRule } from '../../lib/tasks/repeat';

const VARIANT: Record<DueTone, 'danger' | 'accent' | 'neutral'> = { overdue: 'danger', today: 'accent', upcoming: 'neutral' };
const REPEAT_ICON_PX = 11;

/** A task's due day (and time) with one look everywhere: red when late, accent today, quiet later —
 *  and always quiet once the task is done (a finished task is never late). A repeating
 *  task's day wears the repeat glyph and says its rule. */
export function DueBadge({ due, today, done = false, repeat = null, time = null }: {
  due: string | null;
  today: string;
  done?: boolean;
  /** The task's repeat rule as stored (lib/tasks/repeat). */
  repeat?: string | null;
  /** The task's time of day ('HH:MM'), shown after the day. */
  time?: string | null;
}): ReactElement | null {
  if (!due) return null;
  const rule = parseRule(repeat);
  const label = formatDueLabel(due, today, time);
  const words = rule ? describeRule(rule) : null;
  return (
    <Badge variant={done ? 'neutral' : VARIANT[dueTone(due, today)]} pill data-tooltip={words ?? undefined}>
      {words ? <DsIcon name="Repeat" size={REPEAT_ICON_PX} role="img" aria-label={words} /> : null}
      {label}
    </Badge>
  );
}
