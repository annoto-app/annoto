import type { ReactElement } from 'react';
import { Button } from '../ui/Button';
import './unlock.css';

export interface BootMessageProps {
  title: string;
  detail?: string | null;
  /** Why the app cannot start, rather than what it is doing. */
  alert?: boolean;
  /** Shown only once the wait is long enough to notice: a start that takes a moment must not flash a card. */
  late?: boolean;
  /** A way on, when one exists (Try again, Reload). */
  action?: { label: string; onClick(): void };
}

/** A full-screen line while Annoto starts, or why it cannot. The desktop window can be moved by the space around it. */
export function BootMessage({ title, detail, alert = false, late = false, action }: BootMessageProps): ReactElement {
  return (
    <main className={late ? 'unlock unlock--late' : 'unlock'} data-tauri-drag-region aria-labelledby="boot-title">
      <div className="unlock__card" role={alert ? 'alert' : 'status'}>
        <h1 id="boot-title" className="unlock__title">{title}</h1>
        {detail && <p className="unlock__line">{detail}</p>}
        {action && <Button onClick={action.onClick}>{action.label}</Button>}
      </div>
    </main>
  );
}
