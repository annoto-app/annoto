import { useState, type CSSProperties, type DragEvent, type ReactElement } from 'react';
import { Badge } from '../../ui/Badge';
import { Card } from '../../ui/Card';
import { toDisplayRow } from './rowDisplay';
import { SurfaceCheck, DueBadge, SurfaceEmpty } from './SurfaceBits';
import type { RowLookups, SurfaceProps } from './surfaceTypes';
import type { Row } from '../../../lib/collections/types';
import { objectLabel } from '../../../lib/objectLabel';
import type { TaskState } from '../../../lib/tasks/types';
import { Rolling } from '../../ui/Rolling';

// ── Block state columns (fixed, always rendered) ────────────────────────────

type BlockState = TaskState;

const STATE_COLS: { key: BlockState; label: string; badgeVariant: 'neutral' | 'warning' | 'success' }[] = [
  { key: 'open',  label: 'To do', badgeVariant: 'neutral' },
  { key: 'doing', label: 'Doing',  badgeVariant: 'warning' },
  { key: 'done',  label: 'Done',   badgeVariant: 'success' },
];

const isBlockRow = (r: Row): boolean => (r as { entity?: string }).entity === 'block';

// ── Local prop-value grouping (presentation-only) ───────────────────────────

function groupRowsByProp(rows: Row[], prop: string, lookups: RowLookups): { key: string; label: string; rows: Row[] }[] {
  const textOf = lookups.text ?? ((row: Row, p: string) => String(lookups.cell(row, p) ?? ''));
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    const key = textOf(row, prop);
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  // A label's columns keep the label's own order (Todo → Doing → Done), the rest come after,
  // and the empty bucket goes last with a name instead of '(unset)'.
  const order = lookups.choices?.(prop) ?? [];
  const rank = (k: string) => (k === '' ? Infinity : order.includes(k) ? order.indexOf(k) : order.length);
  const none = `No ${lookups.colLabel?.(prop) ?? 'value'}`;
  return [...map.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, r]) => ({ key: key || '(unset)', label: key || none, rows: r }));
}

// ── Board card ───────────────────────────────────────────────────────────────

interface CardDrag { dragging: boolean; onStart: (e: DragEvent) => void; onEnd: () => void }

function BoardCard({
  row,
  today,
  ctx,
  lookups,
  drag,
}: Pick<SurfaceProps, 'today' | 'ctx' | 'lookups'> & { row: Row; drag?: CardDrag }): ReactElement {
  const d = toDisplayRow(row, lookups);
  const iconStyle: CSSProperties | undefined = d.color
    ? ({ color: `var(--type-${d.color}-solid)` } as CSSProperties)
    : undefined;

  const title = objectLabel(d.title);
  const checkable = Boolean(ctx.onToggle && d.state);
  const src = d.isBlock && d.typeLabel ? objectLabel(d.typeLabel) : null;
  return (
    <Card
      interactive
      padding="sm"
      data-move={row.id}
      className={`app-bcard${d.done ? ' is-done' : ''}${drag?.dragging ? ' is-dragging' : ''}`}
      {...(drag ? { draggable: true, onDragStart: drag.onStart, onDragEnd: drag.onEnd } : {})}
    >
      <div className="app-bcard__head">
        {/* A task leads with its checkbox (a control of its own, above the stretched button); an object with its type icon. */}
        {checkable ? (
          <SurfaceCheck row={row} d={d} ctx={ctx} />
        ) : d.icon ? (
          <span className="app-bcard__ic" style={iconStyle} aria-hidden="true">{d.icon}</span>
        ) : null}
        {/* The title button stretches over the whole card, so anywhere else on the card opens the row. */}
        <button type="button" className="app-bcard__open" onClick={() => ctx.onNavigate?.(row)}>
          <span className="app-bcard__title">{title}</span>
        </button>
      </div>
      {/* A todo on a board needs to say which page it lives in. */}
      {(src || d.due) && (
        <div className="app-bcard__foot">
          <span className="app-bcard__src">{src}</span>
          <DueBadge due={d.due} today={today} done={d.done} repeat={d.repeat} time={d.time} />
        </div>
      )}
    </Card>
  );
}

// ── BoardSurface ─────────────────────────────────────────────────────────────

export function BoardSurface({ rows, view, ctx, lookups, today }: SurfaceProps): ReactElement {
  // Drag between state columns: the dragged row id, and the column it hovers.
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<BlockState | null>(null);
  const groupProp = view.group?.[0];
  const hasBlockRows = rows.some(isBlockRow);
  const useBlockStateColumns = hasBlockRows && (!groupProp || groupProp === 'state');

  // Block source with state grouping → fixed 3 columns (always rendered)
  if (useBlockStateColumns) {
    const { onMove } = ctx;
    const endDrag = () => { setDragId(null); setOverCol(null); };
    const dropOn = (state: BlockState) => {
      const row = rows.find((r) => r.id === dragId);
      endDrag();
      if (row && onMove && toDisplayRow(row, lookups).state !== state) onMove(row, state);
    };
    const dropTarget = (state: BlockState) => (onMove ? {
      onDragOver: (e: DragEvent) => { if (!dragId) return; e.preventDefault(); setOverCol(state); },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverCol(null); },
      onDrop: (e: DragEvent) => { e.preventDefault(); dropOn(state); },
    } : {});
    const cardDrag = (row: Row): CardDrag | undefined => (onMove ? {
      dragging: dragId === row.id,
      onStart: (e) => {
        // WebKit needs some data set for the drag to start at all.
        e.dataTransfer?.setData('text/plain', row.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        setDragId(row.id);
      },
      onEnd: endDrag,
    } : undefined);
    return (
      <div className="app-board">
        {STATE_COLS.map((col) => {
          const colRows = rows.filter((r) => toDisplayRow(r, lookups).state === col.key);
          return (
            <div key={col.key} className={`app-col${overCol === col.key ? ' drag-over' : ''}`} {...dropTarget(col.key)}>
              <div className="app-col__head">
                <Badge variant={col.badgeVariant} dot pill>
                  {col.label}
                </Badge>
                <span className="app-count"><Rolling value={colRows.length} /></span>
              </div>
              <div className="app-col__body">
                {colRows.map((row) => (
                  <BoardCard key={row.id} row={row} today={today} ctx={ctx} lookups={lookups} drag={cardDrag(row)} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // Object source (or explicit group prop) → dynamic columns bucketed by cell value.
  // Default to grouping by Type (every object has one → real columns with names),
  // not a non-existent 'status'/'state' prop (which collapsed to one "(unset)" column).
  const effectiveProp = groupProp && groupProp !== 'state' ? groupProp : 'type';
  const groups = groupRowsByProp(rows, effectiveProp, lookups);

  if (groups.length === 0) {
    return <SurfaceEmpty />;
  }

  return (
    <div className="app-board">
      {groups.map((col) => (
        <div key={col.key} className="app-col">
          <div className="app-col__head">
            <h3>{col.label}</h3>
            <span className="app-count">{col.rows.length}</span>
          </div>
          <div className="app-col__body">
            {col.rows.map((row) => (
              <BoardCard
                key={row.id}
                row={row}
                today={today}
                ctx={ctx}
                lookups={lookups}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
