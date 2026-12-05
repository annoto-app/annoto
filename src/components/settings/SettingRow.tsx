import type { ReactElement, ReactNode } from 'react';
import { Check } from '../../lib/icons/ui';

interface Props {
  /** A status mark (20px column) or a type icon (`lead="icon"`, 30px column); none for a plain row. */
  lead?: ReactNode;
  leadSize?: 'mark' | 'icon';
  name: ReactNode;
  about?: ReactNode;
  /** Under the about line (a progress bar, a step's body). */
  extra?: ReactNode;
  /** The row's end: a state, a key, a control. */
  children?: ReactNode;
  /** Makes the whole row one button, named `label`. */
  onClick?: () => void;
  label?: string;
}

/** One settings row (settings spec §4): what it is over a quiet line, and its state or control at the end. */
export function SettingRow({ lead, leadSize = 'mark', name, about, extra, children, onClick, label }: Props): ReactElement {
  const shape = lead === undefined ? 'setup-row--bare' : leadSize === 'icon' ? 'setup-row--icon' : '';
  return (
    <li className={`setup-row ${shape}${onClick ? ' setup-row--link' : ''}`}>
      {lead !== undefined ? <span className="setup-row__lead">{lead}</span> : null}
      <div className="setup-row__about">
        <span className="setup-row__name">{name}</span>
        {about ? <span className="setup-row__line">{about}</span> : null}
        {extra}
      </div>
      <div className="setup-row__end">{children}</div>
      {/* Stretched over the row, so the row reads and clicks as one link. */}
      {onClick ? <button type="button" className="setup-row__hit" aria-label={label} onClick={onClick} /> : null}
    </li>
  );
}

/** Done, working, needs you, or not started. */
export type Tone = 'ok' | 'busy' | 'todo' | 'idle';

/** A row's status circle. With `step`, a step not started yet shows its number. The row's text says the status
 *  in words, so the circle is hidden from screen readers. */
export function StatusMark({ tone, step }: { tone: Tone; step?: number }): ReactElement {
  const content = tone === 'ok' ? <Check /> : tone === 'todo' ? '!' : tone === 'idle' && step ? step : null;
  return <span className={`setup-row__mark setup-row__mark--${tone}${step ? ' setup-row__mark--step' : ''}`} aria-hidden="true">{content}</span>;
}

/** A thin progress bar under a row's about line; `progress` runs from 0 to 1. */
export function SettingBar({ label, progress }: { label: string; progress: number }): ReactElement {
  return (
    <span className="setup-row__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(progress * 100)}>
      <span style={{ transform: `scaleX(${progress})` }} />
    </span>
  );
}
