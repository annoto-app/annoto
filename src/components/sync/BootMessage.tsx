import type { ReactElement } from 'react';
import { Button } from '../ui/Button';
import './unlock.css';

export interface BootMessageProps {
  title: string;
  detail?: string | null;
  /** Why the app cannot start, rather than what it is doing. */
  alert?: boolean;
  /** A way on, when one exists (Try again, Reload). */
  action?: { label: string; onClick(): void };
}

/** A full-screen line while the web build starts, or why it cannot (spec §13). */
export function BootMessage({ title, detail, alert = false, action }: BootMessageProps): ReactElement {
  return (
    <main className="unlock" aria-labelledby="boot-title">
      <div className="unlock__card" role={alert ? 'alert' : 'status'}>
        <h1 id="boot-title" className="unlock__title">{title}</h1>
        {detail && <p className="unlock__line">{detail}</p>}
        {action && <Button onClick={action.onClick}>{action.label}</Button>}
      </div>
    </main>
  );
}
