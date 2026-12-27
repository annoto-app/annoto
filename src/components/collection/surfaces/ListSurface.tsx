import type { ReactElement } from 'react';
import type { TypeColor } from '../../../lib/typeColor';
import { toDisplayRow } from './rowDisplay';
import { SurfaceCheck, SurfaceTitle, DueBadge } from './SurfaceBits';
import type { SurfaceProps } from './surfaceTypes';

// Inline type-chip: a small pill showing the row's type label with the per-type color.
// We use a plain <span> rather than ObjectChip (no navigation, no href) — matches the kit's
// calm secondary-info pattern seen in list rows.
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

export function ListSurface({ rows, view: _view, ctx, lookups, today }: SurfaceProps): ReactElement {
  return (
    <ul className="app-list">
      {rows.map((row) => {
        const d = toDisplayRow(row, lookups);
        const leaving = ctx.leaving?.has(row.id);
        return (
          <li
            key={row.id}
            data-move={row.id}
            className={'app-srow' + (leaving ? ' app-srow--leave' : '')}
          >
            <SurfaceCheck row={row} d={d} ctx={ctx} />
            <SurfaceTitle row={row} d={d} ctx={ctx} />
            <DueBadge due={d.due} today={today} done={d.done} repeat={d.repeat} time={d.time} />
            <TypeChip label={d.typeLabel} color={d.color} />
          </li>
        );
      })}
    </ul>
  );
}
