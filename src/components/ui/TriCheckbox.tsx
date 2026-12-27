import React from 'react';
import { Checkbox } from './Checkbox';
import { progressLabel, type TodoProgress } from '../../lib/tasks/progress';
import type { TaskState } from '../../lib/tasks/types';
import { ProgressRing } from './ProgressRing';

export interface TriCheckboxProps {
  state: TaskState;
  onCycle: () => void;
  label?: string;
  /** Accessible name when there is no visible label: what the task is. */
  ariaLabel?: string;
  /** The to-dos inside it: while it is in progress, a ring says how far along they are. */
  progress?: TodoProgress | null;
}

/** Tri-state task checkbox — click cycles open → doing → done (spec §3.5);
 *  "doing" renders as the indeterminate mark, or as the ring of its to-dos. */
export function TriCheckbox({ state, onCycle, label, ariaLabel = 'Task status', progress }: TriCheckboxProps): React.ReactElement {
  const ring = state === 'doing' ? progress : null;
  return (
    <span className="an-tri" data-tooltip={ring ? progressLabel(ring) : 'To do → doing → done'}>
      <Checkbox
        checked={state === 'done'}
        indeterminate={state === 'doing'}
        mark={ring ? <ProgressRing {...ring} /> : undefined}
        strikeOnCheck={!!label}
        label={label}
        onChange={onCycle}
        aria-label={label ? undefined : ring ? `${ariaLabel}, ${progressLabel(ring)}` : ariaLabel}
      />
    </span>
  );
}
