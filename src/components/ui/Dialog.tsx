import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { isPhone } from '../../hooks/usePhone';
import { lastInputWasKeyboard } from '../../lib/inputModality';
import { X } from '../../lib/icons/ui';
import { IconButton } from './IconButton';

/** Matches --dur-fast: a dialog closed with the pointer fades this long before it unmounts. */
export const DIALOG_EXIT_MS = 140;
/** On a phone a dialog is a sheet, with the height of the screen to go: --dur-base (styles/phone.css). */
export const SHEET_EXIT_MS = 200;

if (typeof document !== 'undefined' && !document.getElementById('annoto-dialog-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-dialog-css';
  s.textContent = `
.an-scrim { position: fixed; inset: 0; z-index: var(--z-overlay); display: flex; align-items: flex-start; justify-content: center; padding: 12vh var(--space-4) var(--space-4); background: var(--surface-overlay); backdrop-filter: blur(2px); transition: opacity var(--dur-base) var(--ease-out); }
.an-dialog { --_w: 560px; display: flex; flex-direction: column; width: var(--_w); max-width: 100%; max-height: 76vh; background: var(--surface-raised); border: 1px solid var(--border-default); border-radius: var(--radius-xl); box-shadow: var(--shadow-xl); overflow: hidden; outline: none; transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-base) var(--ease-out); }
.an-dialog--sm { --_w: 440px; }
.an-dialog--lg { --_w: 960px; }
.an-dialog__head { flex: none; display: flex; align-items: center; gap: var(--space-2); min-height: 56px; padding: var(--space-3) var(--space-4) var(--space-3) var(--space-5); }
.an-dialog__icon { flex: none; display: inline-flex; color: var(--text-tertiary); }
.an-dialog__icon svg { width: 18px; height: 18px; display: block; }
.an-dialog__title { flex: none; margin: 0; font: var(--type-h4); letter-spacing: var(--tracking-snug); color: var(--text-primary); }
.an-dialog__meta { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--type-ui); color: var(--text-tertiary); }
.an-dialog__end { flex: 1; min-width: 0; display: flex; justify-content: flex-end; margin-left: var(--space-3); }
.an-dialog__end > .an-input-wrap { flex: 1; }
.an-dialog--lg .an-dialog__end > .an-input-wrap { max-width: 360px; }
.an-dialog__end .an-input::-webkit-search-cancel-button { display: none; }
.an-dialog__meta + .an-dialog__end { flex: none; }
.an-dialog__head > .an-iconbtn { flex: none; margin-left: auto; }
.an-dialog__body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--space-1) var(--space-5) var(--space-4); font: var(--type-ui); color: var(--text-primary); }
.an-dialog__foot { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: var(--space-2); padding: var(--space-2) var(--space-5) var(--space-5); }
.an-dialog__note { margin-right: auto; font: var(--type-caption); color: var(--text-tertiary); }
/* md and lg scroll their content: hairlines keep the header and the actions put. */
.an-dialog--md .an-dialog__head, .an-dialog--lg .an-dialog__head { border-bottom: 1px solid var(--border-subtle); }
.an-dialog--md .an-dialog__body, .an-dialog--lg .an-dialog__body { padding: var(--space-4) var(--space-5); }
.an-dialog--md .an-dialog__foot, .an-dialog--lg .an-dialog__foot { padding: var(--space-3) var(--space-5); border-top: 1px solid var(--border-subtle); }
/* Enters with a fade and a slight settle from the centre; a keyboard open is instant. Leaves faster than it came. */
@starting-style {
  .an-scrim { opacity: 0; }
  .an-scrim .an-dialog { opacity: 0; transform: scale(var(--enter-scale)); }
}
.an-scrim[data-instant], .an-scrim[data-instant] .an-dialog { transition: none; }
.an-scrim[data-closing] { opacity: 0; pointer-events: none; transition: opacity var(--dur-fast) var(--ease-out); }
.an-scrim[data-closing] .an-dialog { opacity: 0; transform: scale(var(--enter-scale)); transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out); }
`;
  document.head.appendChild(s);
}

export interface DialogControl {
  closing: boolean;
  /** Close: after the exit fade when the pointer asked, at once when a key did (Esc, Enter on a button). */
  close: () => void;
}

/** Owns a dialog's close. `onClose` runs once, when the dialog should unmount. */
export function useDialog(onClose: () => void): DialogControl {
  const [closing, setClosing] = useState(false);
  const asked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = useCallback(() => {
    if (asked.current) return;
    asked.current = true;
    if (lastInputWasKeyboard()) {
      onCloseRef.current();
      return;
    }
    setClosing(true);
    timer.current = setTimeout(() => onCloseRef.current(), isPhone() ? SHEET_EXIT_MS : DIALOG_EXIT_MS);
  }, []);
  return { closing, close };
}

export interface ScrimProps {
  children: React.ReactNode;
  /** A click on the scrim itself (not one that started inside and was dragged out, as a text selection). */
  onDismiss?: () => void;
  closing?: boolean;
  /** No entrance: opened from the keyboard. */
  instant?: boolean;
  className?: string;
}

/** The one modal backdrop: dims and blurs the app, holds the surface near the top so a growing one never jumps. */
export function Scrim({ children, onDismiss, closing = false, instant = false, className = '' }: ScrimProps): React.ReactElement {
  const pressedInside = useRef(false);
  return (
    <div
      className={['an-scrim', className].filter(Boolean).join(' ')}
      data-closing={closing || undefined}
      data-instant={instant || undefined}
      onMouseDown={(e) => { pressedInside.current = e.target !== e.currentTarget; }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pressedInside.current) onDismiss?.();
        pressedInside.current = false;
      }}
    >
      {children}
    </div>
  );
}

export interface DialogProps {
  control: DialogControl;
  title: React.ReactNode;
  /** sm 440px (a choice, a confirmation), md 560px (a form), lg 960px (a reference or a two-pane view). */
  size?: 'sm' | 'md' | 'lg';
  /** alertdialog: a confirmation. No Close button and the scrim does not dismiss it; Esc still cancels. */
  role?: 'dialog' | 'alertdialog';
  icon?: React.ReactNode;
  /** Quiet text after the title, such as the name of the note it is about. */
  meta?: React.ReactNode;
  /** A control in the header before Close, such as a search field. */
  headerEnd?: React.ReactNode;
  /** The actions, right-aligned, the main one last. A leading `.an-dialog__note` sits on the left. */
  footer?: React.ReactNode;
  /** False while something is in flight: Esc, the scrim and Close do nothing. */
  dismissible?: boolean;
  'aria-describedby'?: string;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}

/**
 * Every modal: one scrim, a header (title, Close), a body that scrolls and a footer for the actions. Focus moves in
 * (to the first control, never Close) and back to where it was; Tab stays inside; Esc closes.
 */
export function Dialog(props: DialogProps): React.ReactElement {
  const { control, title, size = 'md', role = 'dialog', icon, meta, headerEnd, footer, dismissible = true, className = '', bodyClassName = '', children } = props;
  const { closing, close } = control;
  const [instant] = useState(lastInputWasKeyboard);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const alert = role === 'alertdialog';
  useFocusTrap(panelRef, { onEscape: dismissible ? close : undefined, active: !closing });

  return (
    <Scrim closing={closing} instant={instant} onDismiss={alert || !dismissible ? undefined : close}>
      <div
        ref={panelRef}
        className={['an-dialog', `an-dialog--${size}`, className].filter(Boolean).join(' ')}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={props['aria-describedby']}
      >
        <header className="an-dialog__head">
          {icon ? <span className="an-dialog__icon" aria-hidden="true">{icon}</span> : null}
          <h2 id={titleId} className="an-dialog__title">{title}</h2>
          {meta ? <span className="an-dialog__meta">{meta}</span> : null}
          {headerEnd ? <div className="an-dialog__end">{headerEnd}</div> : null}
          {alert ? null : (
            <IconButton label="Close" shortcut="Esc" onClick={close} disabled={!dismissible} data-no-autofocus="">
              <X size={16} />
            </IconButton>
          )}
        </header>
        <div className={['an-dialog__body', bodyClassName].filter(Boolean).join(' ')}>{children}</div>
        {footer ? <footer className="an-dialog__foot">{footer}</footer> : null}
      </div>
    </Scrim>
  );
}
