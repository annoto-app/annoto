import { useId, type ReactElement, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Collapse } from '../ui/Collapse';

interface RowProps {
  /** What stands before the text: a box to tick, a dot. */
  box?: ReactElement;
  text: string;
  /** The text in full, where the row cuts it (Done today). */
  tooltip?: string;
  /** What it is about and when, right after the text. */
  about?: ReactNode;
  done?: boolean;
  /** Just ticked, on its way out. */
  leaving?: boolean;
  tools?: ReactNode;
  /** Opens where it was written; without it the text is only read. */
  onOpen?(): void;
}

/** A to-do of another note, or a line dated today, in today's note. */
export function DayRow({ box, text, tooltip, about, done, leaving, tools, onOpen }: RowProps): ReactElement {
  const cls = `also-row__text app-todo-text${done ? ' done' : ''}`;
  return (
    <li className={leaving ? 'also-row app-carry--leave' : 'also-row'}>
      {box ?? <span className="also-row__none" />}
      <div className="also-row__body">
        {onOpen
          ? <button type="button" data-home-row="" className={cls} data-tooltip={tooltip} onClick={onOpen}>{leaving ? <span>{text}</span> : text}</button>
          : <span className={cls} data-tooltip={tooltip}>{text}</span>}
        {about ? <span className="also-row__about">{about}</span> : null}
        {tools ? <span className="also-row__tools">{tools}</span> : null}
      </div>
    </li>
  );
}

interface FoldProps {
  label: string;
  count: number;
  className?: string;
  icon?: ReactNode;
  /** At the end of the line, open or not. */
  end?: ReactNode;
  open: boolean;
  onToggle(): void;
  /** Its rows; none leaves the line alone, with nothing to open. */
  children?: ReactNode;
}

/** One line of today's note, what it is and how many, that opens on its rows. */
export function DayFold({ label, count, className = '', icon, end, open, onToggle, children }: FoldProps): ReactElement {
  const body = useId();
  const words = <>{icon}{label}{' '}<span className="also-h__n">{count}</span></>;
  return (
    <section aria-label={label} className={className || undefined}>
      <div className="also-fold">
        <h2 className="also-h">
          {children ? (
            <button type="button" className="also-fold__b" aria-expanded={open} aria-controls={body} onClick={onToggle}>
              {words}<ChevronRight size={14} className="topic__chev" aria-hidden="true" />
            </button>
          ) : words}
        </h2>
        {end}
      </div>
      <div id={body}><Collapse open={open && Boolean(children)}><ul className="also-list">{children}</ul></Collapse></div>
    </section>
  );
}
