import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../ui/Button';

export interface QPopButtonProps {
  label: string;
  icon?: ReactNode;
  /** Icon-only trigger: render no text, use `label` as the accessible name. */
  iconOnly?: boolean;
  /** Shown as a count badge when > 0; also tints the button as active. */
  badge?: number;
  /** Popover width in px. */
  width?: number;
  /** Anchor edge — 'end' right-aligns the popover (for right-edge triggers). */
  align?: 'start' | 'end';
  /** Controlled open state (omit for self-managed). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: (close: () => void) => ReactNode;
}

/**
 * Kit query-bar control: a ghost button with an optional count badge that opens
 * a popover panel. Mirrors the design kit's Filter/Sort/Group buttons
 * (`.q-anchor` + `.q-n` + popover). Reuses the builder's `.qb-scrim`/`.qb-pop`.
 */
export function QPopButton({
  label,
  icon,
  iconOnly = false,
  badge,
  width,
  align = 'start',
  open: openProp,
  onOpenChange,
  children,
}: QPopButtonProps): React.ReactElement {
  const [openState, setOpenState] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : openState;
  const setOpen = (next: boolean) => {
    if (!controlled) setOpenState(next);
    onOpenChange?.(next);
  };
  const close = () => setOpen(false);
  const active = (badge ?? 0) > 0;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <span className="qb-anchor">
      <Button
        variant="ghost"
        size="sm"
        leadingIcon={icon}
        className={active ? 'q-on' : ''}
        aria-label={iconOnly ? label : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {iconOnly ? null : label}
        {active ? <span className="q-n">{badge}</span> : null}
      </Button>
      {open && (
        <>
          <div className="qb-scrim" onClick={close} />
          <div
            className={`qb-pop${align === 'end' ? ' qb-pop--end' : ''}`}
            role="dialog"
            aria-label={label}
            style={width ? { width } : undefined}
          >
            {children(close)}
          </div>
        </>
      )}
    </span>
  );
}
