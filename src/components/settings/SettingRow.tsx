import type { ReactElement, ReactNode } from 'react';

interface Props {
  /** A status mark (20px column) or a type icon (`lead="icon"`, 30px column); none for a plain row. */
  lead?: ReactNode;
  leadSize?: 'mark' | 'icon';
  name: ReactNode;
  about?: ReactNode;
  /** Under the about line (a progress bar). */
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
