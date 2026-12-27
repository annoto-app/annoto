import type { ReactElement, ReactNode } from 'react';
import type { Row } from '../../../lib/collections/types';
import type { TypeColor } from '../../../lib/typeColor';
import { toDisplayRow } from './rowDisplay';
import { SurfaceCheck, SurfaceTitle, SurfaceDue } from './SurfaceBits';
import type { SurfaceProps } from './surfaceTypes';
import { ChevronDown } from '../../../lib/icons/ui';

const DEFAULT_COLS = ['title', 'type', 'due'] as const;

const BUILTIN: Record<string, string> = { title: 'Title', type: 'Type', due: 'Due' };

/** The longest day a cell writes ("Wed, Dec 16", "Jan 16, 2027") on one line. */
const DAY_WIDTH = '92px';

/** Title gets the room; every other column shares the rest evenly, a day never with less than it needs, unless the
 *  table is so narrow that the days alone would fill it. */
const gridOf = (cols: readonly string[], isDate: (col: string) => boolean = () => false) =>
  cols.map((c) => (c === 'title' ? 'minmax(0, 2.4fr)' : isDate(c) ? `minmax(min(${DAY_WIDTH}, ${Math.floor(100 / cols.length)}%), 1fr)` : 'minmax(0, 1fr)')).join(' ');

function TypeCell({ label, color }: { label: string; color: TypeColor | undefined }): ReactElement {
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

function cellContent(
  col: string,
  row: Row,
  d: ReturnType<typeof toDisplayRow>,
  ctx: SurfaceProps['ctx'],
  today: string,
  cell: (row: Row, col: string) => ReactNode,
): ReactNode {
  if (col === 'type') {
    return <TypeCell label={d.typeLabel} color={d.color} />;
  }
  if (col === 'due') {
    return <SurfaceDue row={row} d={d} ctx={ctx} today={today} />;
  }
  // title is rendered separately in the title cell; this branch handles extra cols
  return cell(row, col);
}

export function TableSurface({ rows, view, ctx, lookups, today }: SurfaceProps): ReactElement {
  const cols = view.cols && view.cols.length > 0 ? view.cols : [...DEFAULT_COLS];

  return (
    <div className="app-table" style={{ '--_cols': gridOf(cols, lookups.isDate) } as React.CSSProperties}>
      {/* Header row */}
      <div className="app-tr app-tr--head" role="row">
        {cols.map((col) => {
          const label = lookups.colLabel?.(col) ?? BUILTIN[col] ?? col;
          const dir = ctx.sort?.find((s) => s.prop === col)?.dir;
          return (
            <div key={col} className="app-td" role="columnheader" aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
              {ctx.onSort ? (
                <button type="button" className="app-th" data-dir={dir} onClick={() => ctx.onSort!(col)}>
                  {label}
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
              ) : label}
            </div>
          );
        })}
      </div>

      {/* Data rows */}
      {rows.map((row) => {
        const d = toDisplayRow(row, lookups);
        const leaving = ctx.leaving?.has(row.id);
        return (
          <div
            key={row.id}
            data-move={row.id}
            className={'app-tr' + (leaving ? ' app-tr--leave' : '')}
            role="row"
          >
            {cols.map((col) => (
              <div key={col} className={'app-td' + (col === 'title' ? ' app-td--title' : lookups.isDate?.(col) ? ' app-td--date' : '')} role="cell">
                {col === 'title' ? (
                  <>
                    <SurfaceCheck row={row} d={d} ctx={ctx} />
                    <SurfaceTitle row={row} d={d} ctx={ctx} />
                  </>
                ) : (
                  cellContent(col, row, d, ctx, today, lookups.cell)
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
