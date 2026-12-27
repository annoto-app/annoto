import type { ReactElement } from 'react';
import { toDisplayRow } from './rowDisplay';
import { SurfaceCheck, SurfaceTitle, DueBadge, SurfaceEmpty } from './SurfaceBits';
import type { SurfaceProps } from './surfaceTypes';
import type { TypeColor } from '../../../lib/typeColor';
import { Rolling } from '../../ui/Rolling';

// Inline type chip — same as ListSurface
function TypeChip({ label, color }: { label: string; color: TypeColor | undefined }): ReactElement {
  const style = color
    ? ({
        '--_solid': `var(--type-${color}-solid)`,
        '--_soft': `var(--type-${color}-soft)`,
      } as React.CSSProperties)
    : undefined;
  return (
    <span className="app-srow__type" style={style}>
      {label}
    </span>
  );
}

interface Bucket {
  key: string;
  label: string;
  ov: boolean;
  test: (d: ReturnType<typeof toDisplayRow>) => boolean;
}

/* Done wins over the due buckets — a completed task lands in the trailing Done
   section (spec §3.5 agenda "+ Done"), never back in Overdue. One just ticked (ctx.leaving)
   stays in its due bucket until it has animated out. */
function makeBuckets(today: string): Bucket[] {
  return [
    { key: 'overdue',  label: 'Overdue',  ov: true,  test: (d) => !d.done && d.due != null && d.due < today },
    { key: 'today',   label: 'Today',    ov: false, test: (d) => !d.done && d.due === today },
    { key: 'upcoming',label: 'Upcoming', ov: false, test: (d) => !d.done && d.due != null && d.due > today },
    { key: 'none',    label: 'No date',  ov: false, test: (d) => !d.done && d.due == null },
    { key: 'done',    label: 'Done',     ov: false, test: (d) => d.done },
  ];
}

export function AgendaSurface({ rows, view: _view, ctx, lookups, today }: SurfaceProps): ReactElement {
  const buckets = makeBuckets(today);

  const groups = buckets
    .map((b) => ({
      ...b,
      rows: rows.filter((row) => {
        const d = toDisplayRow(row, lookups);
        return b.test(ctx.leaving?.has(row.id) ? { ...d, done: false } : d);
      }),
    }))
    .filter((g) => g.rows.length > 0);

  if (groups.length === 0) {
    return <SurfaceEmpty />;
  }

  return (
    <div className="app-agenda">
      {groups.map((g) => (
        <div className="app-agenda__sec" key={g.key} data-move={`bucket-${g.key}`}>
          <div className={`app-agenda__h${g.ov ? ' ov' : ''}`}>
            {g.label}
            <span className="app-count"><Rolling value={g.rows.length} /></span>
          </div>
          <ul className="app-list">
            {g.rows.map((row) => {
              const d = toDisplayRow(row, lookups);
              const leaving = d.done && ctx.leaving?.has(row.id);
              return (
                <li
                  key={row.id}
                  data-move={row.id}
                  className={'app-srow' + (leaving ? ' app-srow--leave' : '') + (ctx.added === row.id ? ' app-srow--added' : '')}
                >
                  <SurfaceCheck row={row} d={d} ctx={ctx} />
                  <SurfaceTitle row={row} d={d} ctx={ctx} />
                  {/* the Today heading already says when; a "Today" chip on every row is noise, unless it has a time */}
                  {(g.key !== 'today' || d.time) && <DueBadge due={d.due} today={today} done={d.done} repeat={d.repeat} time={d.time} />}
                  <TypeChip label={d.typeLabel} color={d.color} />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
