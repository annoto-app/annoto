import { useEffect, useState, type ReactElement } from 'react';
import { CircleAlert } from 'lucide-react';
import { Check, X } from '../../lib/icons/ui';
import { dismissToast, runToastAction, useToasts, type Toast } from './toastStore';
import { Kbd } from '../ui/Kbd';

/** Every toast in the app, stacked at the bottom of the window. Mounted once, in App. The region is always in the page,
 *  so a screen reader hears each toast as it arrives; an error is an alert and is read out at once. */
export function Toaster(): ReactElement {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="an-toaster" aria-live="polite" aria-label="Notifications">
      {toasts.map((t) => <ToastItem key={t.id} toast={t} />)}
    </div>
  );
}

function ToastItem({ toast }: { toast: Toast }): ReactElement {
  // Pointing at it or tabbing into it holds it, so there is time to read it or reach its button.
  const [held, setHeld] = useState(false);
  const { id, duration } = toast;

  useEffect(() => {
    if (held || duration === null) return;
    // ponytail: the full time starts again after a hold, not the time left.
    const t = setTimeout(() => dismissToast(id), duration);
    return () => clearTimeout(t);
  }, [id, duration, held]);

  const isError = toast.tone === 'error';
  return (
    <div
      className={`an-toast an-toast--${toast.tone}`}
      role={isError ? 'alert' : undefined}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {toast.tone === 'done' ? <Check size={15} aria-hidden="true" /> : null}
      {isError ? <CircleAlert size={15} aria-hidden="true" /> : null}
      <span className="an-toast__text">{toast.text}</span>
      {toast.action ? (
        <button type="button" className="an-toast__action" onClick={() => runToastAction(id)}>
          {toast.action.label}
          {toast.action.hint ? <Kbd size="sm" aria-hidden="true">{toast.action.hint}</Kbd> : null}
        </button>
      ) : null}
      {duration === null ? (
        <button type="button" className="an-toast__close" aria-label="Dismiss" onClick={() => dismissToast(id)}><X size={14} /></button>
      ) : null}
    </div>
  );
}
