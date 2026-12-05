import React from 'react';
import { Checkbox } from './Checkbox';
import type { TaskState } from '../../lib/tasks/types';

export interface TriCheckboxProps {
  state: TaskState;
  onCycle: () => void;
  label?: string;
  /** Accessible name when there is no visible label: what the task is. */
  ariaLabel?: string;
}

/** Tri-state task checkbox — click cycles open → doing → done (spec §3.5);
 *  "doing" renders as the indeterminate mark. */
export function TriCheckbox({ state, onCycle, label, ariaLabel }: TriCheckboxProps): React.ReactElement {
  return (
    <span className="an-tri" data-tooltip="To do → doing → done">
      <Checkbox
        checked={state === 'done'}
        indeterminate={state === 'doing'}
        strikeOnCheck={!!label}
        label={label}
        onChange={onCycle}
        aria-label={label ? undefined : ariaLabel ?? 'Task status'}
      />
    </span>
  );
}
