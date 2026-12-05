import type { CSSProperties, ReactElement } from 'react';
import { toDisplayRow } from './rowDisplay';
import type { SurfaceProps } from './surfaceTypes';

const fmtDate = (iso: string): string =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Convert YYYY-MM-DD to a Date at local midnight (avoids TZ off-by-one). */
function parseLocal(iso: string): Date {
  return new Date(iso + 'T00:00:00');
}

/** Compute the 30-day window start = today - 6 days (pure, from injected `today`). */
function windowStart(today: string): Date {
  const d = parseLocal(today);
  d.setDate(d.getDate() - 6);
  return d;
}

/** Return position % (0-100) of `iso` within the 30-day window starting at `start`. */
function dotPos(iso: string, start: Date): number {
  const SPAN_MS = 30 * 24 * 60 * 60 * 1000;
  const offset = parseLocal(iso).getTime() - start.getTime();
  return Math.max(0, Math.min(100, (offset / SPAN_MS) * 100));
}

export function TimelineSurface({ rows, view: _view, ctx: _ctx, lookups, today }: SurfaceProps): ReactElement {
  const displayRows = rows.map((row) => ({ row, d: toDisplayRow(row, lookups) }));
  const dated = displayRows
    .filter(({ d }) => d.due != null)
    .sort((a, b) => (a.d.due! < b.d.due! ? -1 : a.d.due! > b.d.due! ? 1 : 0));
  const none = displayRows.filter(({ d }) => d.due == null);

  const start = windowStart(today);
  const end = new Date(start);
  end.setDate(end.getDate() + 30);

  return (
    <div className="app-timeline">
      {/* Axis: start label, "today" marker, end label */}
      <div className="app-timeline__axis">
        <span>{fmtDate(start.toISOString().slice(0, 10))}</span>
        <span
          className="app-timeline__now"
          style={{ position: 'absolute', left: `${dotPos(today, start)}%`, transform: 'translateX(-50%)' }}
        >
          today
        </span>
        <span>{fmtDate(end.toISOString().slice(0, 10))}</span>
      </div>

      {/* Dated rows */}
      {dated.map(({ row, d }) => {
        const pos = dotPos(d.due!, start);
        const dotStyle: CSSProperties = {
          left: `${pos}%`,
          background: d.color ? `var(--type-${d.color}-solid)` : 'var(--text-tertiary)',
        };
        return (
          <div className="app-timeline__row" key={row.id}>
            <span className="app-timeline__t">{d.title}</span>
            <span className="app-timeline__track">
              <span
                className="app-timeline__dot"
                style={dotStyle}
                aria-label={`${d.title} — ${fmtDate(d.due!)}`}
                data-tooltip={`${d.title} — ${fmtDate(d.due!)}`}
              />
            </span>
            <span className="app-timeline__d">{fmtDate(d.due!)}</span>
          </div>
        );
      })}

      {/* Footer: undated count */}
      {none.length > 0 && (
        <div className="app-timeline__none">{none.length} without a date</div>
      )}
    </div>
  );
}
