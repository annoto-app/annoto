import { useEffect, useState, type ReactElement } from 'react';
import { CircleAlert } from 'lucide-react';
import { Check, X } from '../../lib/icons/ui';
import { dismissToast, runToastAction, useToasts, type Toast } from './toastStore';
import { Kbd } from '../ui/Kbd';
import { ListMotion } from '../ui/ListMotion';
import { useSwipeAway } from './useSwipeAway';

/** Every toast in the app, stacked at the bottom of the window. Mounted once, in App. The region is always in the page,
 *  so a screen reader hears each toast as it arrives; an error is an alert and is read out at once. When one leaves it
 *  fades and the others slide to close the gap (the dock is their `data-move-root`). */
export function Toaster(): ReactElement {
  const toasts = useToasts((s) => s.toasts);
  return (
    <>
      <ListMotion order={toasts.map(placeOf).join()} />
      <div className="an-toaster" aria-live="polite" aria-label="Notifications">
        {/* An error is a new element, so it is read out at once even where another toast was. */}
        {toasts.map((t) => <ToastItem key={`${placeOf(t)}${t.tone === 'error' ? '!' : ''}`} toast={t} />)}
      </div>
    </>
  );
}

/** Toasts with one key share one place: the next one changes the words of the pill that is there. */
const placeOf = (t: Toast): string => t.key ?? t.id;

function ToastItem({ toast }: { toast: Toast }): ReactElement {
  // Pointing at it or tabbing into it holds it, so there is time to read it or reach its button.
  const [held, setHeld] = useState(false);
  const { id, duration } = toast;
  const [first] = useState(id);
  const swipe = useSwipeAway(() => dismissToast(id));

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
      data-move={placeOf(toast)}
      {...swipe}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {toast.tone === 'done' ? <Check size={15} aria-hidden="true" /> : null}
      {isError ? <CircleAlert size={15} aria-hidden="true" /> : null}
      <span key={id} className="an-toast__text" data-changed={id === first ? undefined : ''}>{toast.text}</span>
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
