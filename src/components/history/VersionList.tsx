import { useEffect, useRef, type KeyboardEvent, type ReactElement } from 'react';
import type { DocVersion } from '../../lib/db/VersionRepo';
import { deviceLabel, REASONS } from '../../lib/history/versionFacts';
import { dayLabel, timeLabel } from '../../lib/history/versionTime';

interface Props {
  /** Oldest first. */
  versions: readonly DocVersion[];
  /** The step shown: an index in `versions`, or their length for the note as it is now. */
  value: number;
  own: string | null;
  onPick: (step: number) => void;
  onClose: () => void;
}

/** Every version by day, newest first, for going straight to a date. */
export function VersionList({ versions, value, own, onPick, onClose }: Props): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    chosen?.focus({ preventScroll: true });
    chosen?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    // The panel is outside the dialog's focus trap: Tab goes back to what opened it, never behind the dialog.
    if (e.key === 'Tab') {
      e.preventDefault();
      onClose();
      return;
    }
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const to: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 };
    if (!(e.key in to)) return;
    e.preventDefault();
    rows[Math.min(Math.max(to[e.key], 0), rows.length - 1)]?.focus();
  };

  const days = new Map<string, { version: DocVersion; step: number }[]>();
  for (let step = versions.length - 1; step >= 0; step--) {
    const day = dayLabel(versions[step].savedAt);
    days.set(day, [...(days.get(day) ?? []), { version: versions[step], step }]);
  }

  const row = (step: number, when: string, label: string, reason?: string | null) => (
    <button key={step} type="button" role="option" aria-selected={value === step} tabIndex={value === step ? 0 : -1}
      className="vh-row" onClick={() => onPick(step)}>
      <span className="vh-row__when">{when}</span>
      <span className="vh-row__who">{label}</span>
      {reason ? <span className="vh-row__why">{reason}</span> : null}
    </button>
  );

  return (
    <div className="vh-list" role="listbox" aria-label="Versions" ref={list} onKeyDown={onKeyDown}>
      {row(versions.length, 'Now', 'Current version')}
      {[...days].map(([day, entries]) => (
        <div key={day} role="group" aria-label={day}>
          <div className="vh-list__day" aria-hidden="true">{day}</div>
          {entries.map(({ version: v, step }) => row(step, timeLabel(v.savedAt), deviceLabel(v.device, own), REASONS[v.reason]))}
        </div>
      ))}
    </div>
  );
}
