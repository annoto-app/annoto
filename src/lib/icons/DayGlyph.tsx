import type { ReactElement } from 'react';

/** A calendar page with the day's number on it: the Daily note's icon, a new one each morning. */
export function DayGlyph({ day, size = 16 }: { day: number; size?: number }): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3.5" width="18" height="17.5" rx="3.5" />
      <text x="12" y="16.8" textAnchor="middle" fill="currentColor" stroke="none" className="day-glyph">{day}</text>
    </svg>
  );
}
