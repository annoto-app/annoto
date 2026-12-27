import { useState, type ReactElement, type ReactNode } from 'react';
import type { Row } from '../../../lib/collections/types';
import type { TypeColor } from '../../../lib/typeColor';
import { toDisplayRow } from './rowDisplay';
import { SurfaceCheck, SurfaceTitle, SurfaceDue } from './SurfaceBits';
import type { SurfaceProps } from './surfaceTypes';
import { cellKind } from './cellKind';
import { DateCell, EditableCell } from './EditableCell';
import { useCellGrid } from './useCellGrid';
import { ChevronDown } from '../../../lib/icons/ui';

const DEFAULT_COLS = ['title', 'type', 'due'] as const;

/** Of a type with more properties than this, a table shows the first ones: more would leave no room to read any. */
const OWN_COLS = 5;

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
  // With no columns chosen, objects of one type show what that type holds: the cells there are to write in.
  const kinds = new Set(rows.map((r) => lookups.rowProps?.(r).join() ?? ''));
  const own = kinds.size === 1 ? [...kinds][0] : '';
  const cols = view.cols?.length ? view.cols : own ? ['title', ...own.split(',').slice(0, OWN_COLS)] : [...DEFAULT_COLS];
  const [editing, setEditing] = useState<{ row: string; col: string } | null>(null);
  const grid = useCellGrid(setEditing);
  const nameOf = (col: string) => lookups.colLabel?.(col) ?? BUILTIN[col] ?? col;

  /** The editor closed: Enter goes on down the column, a pick or Esc stays. */
  const done = (row: string, col: string) => (refocus: boolean, down = false) => {
    setEditing(null);
    const next = down ? rows[rows.findIndex((r) => r.id === row) + 1]?.id : undefined;
    if (refocus) grid.back({ row: next ?? row, col });
  };

  return (
    <div {...grid.props} className="app-table" aria-label={view.name} style={{ '--_cols': gridOf(cols, lookups.isDate) } as React.CSSProperties}>
      {/* Header row */}
      <div className="app-tr app-tr--head" role="row">
        {cols.map((col) => {
          const dir = ctx.sort?.find((s) => s.prop === col)?.dir;
          return (
            <div key={col} className="app-td" data-col={col} role="columnheader" tabIndex={-1} aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
              {ctx.onSort ? (
                <button type="button" className="app-th" data-dir={dir} onClick={() => ctx.onSort!(col)}>
                  {nameOf(col)}
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
              ) : nameOf(col)}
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
            {cols.map((col) => {
              const def = lookups.def?.(row, col);
              const kind = ctx.editable ? cellKind(row, col, def) : null;
              const name = nameOf(col);
              const value = col === 'title' ? <SurfaceTitle row={row} d={d} ctx={ctx} /> : cellContent(col, row, d, ctx, today, lookups.cell);
              const edited = kind === 'date' ? <DateCell row={row} col={col} d={d} today={today} name={name} />
                : kind ? (
                  <EditableCell row={row} def={col === 'title' ? undefined : def} name={name}
                    editing={editing?.row === row.id && editing.col === col} onDone={done(row.id, col)}>{value}</EditableCell>
                ) : value;
              return (
                <div key={col} className={'app-td' + (col === 'title' ? ' app-td--title' : lookups.isDate?.(col) ? ' app-td--date' : '')}
                  data-col={col} data-kind={kind ?? undefined} role="gridcell" tabIndex={-1} aria-readonly={kind ? undefined : true}>
                  {col === 'title' ? <SurfaceCheck row={row} d={d} ctx={ctx} /> : null}
                  {edited}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
