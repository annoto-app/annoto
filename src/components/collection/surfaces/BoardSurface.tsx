import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { Badge } from '../../ui/Badge';
import { Card } from '../../ui/Card';
import { toDisplayRow } from './rowDisplay';
import { useCardDrag } from './useCardDrag';
import { SurfaceCheck, SurfaceDue, SurfaceEmpty } from './SurfaceBits';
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

/** How a card is moved to another column: carried there, or Alt+←/→ from the keyboard. */
interface CardMove { carried: boolean; onPointerDown: (e: PointerEvent<HTMLElement>) => void; onKeyDown: (e: KeyboardEvent<HTMLElement>) => void }

function BoardCard({
  row,
  today,
  ctx,
  lookups,
  move,
}: Pick<SurfaceProps, 'today' | 'ctx' | 'lookups'> & { row: Row; move?: CardMove }): ReactElement {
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
      className={`app-bcard${d.done ? ' is-done' : ''}${move ? ' app-bcard--moves' : ''}${move?.carried ? ' is-dragging' : ''}`}
      onPointerDown={move?.onPointerDown}
      onKeyDown={move?.onKeyDown}
    >
      <div className="app-bcard__head">
        {/* A task leads with its checkbox (a control of its own, above the stretched button); an object with its type icon. */}
        {checkable ? (
          <SurfaceCheck row={row} d={d} ctx={ctx} />
        ) : d.icon ? (
          <span className="app-bcard__ic" style={iconStyle} aria-hidden="true">{d.icon}</span>
        ) : null}
        {/* The title button stretches over the whole card, so anywhere else on the card opens the row. */}
        <button type="button" className="app-bcard__open" aria-keyshortcuts={move ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined} onClick={() => ctx.onNavigate?.(row)}>
          <span className="app-bcard__title">{title}</span>
        </button>
      </div>
      {/* A todo on a board needs to say which page it lives in. */}
      {(src || d.due) && (
        <div className="app-bcard__foot">
          <span className="app-bcard__src">{src}</span>
          <SurfaceDue row={row} d={d} ctx={ctx} today={today} />
        </div>
      )}
    </Card>
  );
}

// ── BoardSurface ─────────────────────────────────────────────────────────────

export function BoardSurface({ rows, view, ctx, lookups, today }: SurfaceProps): ReactElement {
  const { onMove } = ctx;
  const board = useRef<HTMLDivElement>(null);
  /** A card moved from the keyboard: its column draws it anew, which drops the focus, so it is focused again. */
  const refocus = useRef<string | null>(null);
  /** What the keyboard asked for: said once the card is there, as not every object has every state. */
  const [asked, setAsked] = useState<{ id: string; to: BlockState } | null>(null);
  const put = (id: string, state: BlockState) => {
    const row = rows.find((r) => r.id === id);
    if (row) onMove?.(row, state);
  };
  const { carrying, over, pickUp } = useCardDrag<BlockState>(put);

  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    const card = [...(board.current?.querySelectorAll<HTMLElement>('[data-move]') ?? [])].find((el) => el.dataset.move === id);
    if (card?.contains(document.activeElement)) return; // not moved yet
    refocus.current = null;
    // Only the focus the move dropped: by now the person may be writing somewhere else.
    if (document.activeElement === document.body) card?.querySelector<HTMLElement>('.app-bcard__open')?.focus();
  }, [rows]);

  const groupProp = view.group?.[0];
  const hasBlockRows = rows.some(isBlockRow);
  const useBlockStateColumns = hasBlockRows && (!groupProp || groupProp === 'state');

  // Block source with state grouping → fixed 3 columns (always rendered)
  if (useBlockStateColumns) {
    const byKey = (e: KeyboardEvent<HTMLElement>, row: Row, col: number) => {
      if (!e.currentTarget.contains(e.target as Node)) return; // its date picker, drawn on the body
      const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      const to = STATE_COLS[col + step];
      if (!e.altKey || !step) return;
      e.preventDefault(); // Alt+← is Back in a browser
      if (!to) return;
      refocus.current = row.id;
      setAsked({ id: row.id, to: to.key });
      put(row.id, to.key);
    };
    const moveOf = (row: Row, col: number): CardMove | undefined => (onMove ? {
      carried: carrying === row.id,
      onPointerDown: (e) => pickUp(e, row.id, STATE_COLS[col].key),
      onKeyDown: (e) => byKey(e, row, col),
    } : undefined);
    const there = asked && rows.find((r) => r.id === asked.id && toDisplayRow(r, lookups).state === asked.to);
    const said = there ? `${objectLabel(toDisplayRow(there, lookups).title)}: ${STATE_COLS.find((c) => c.key === asked.to)!.label}` : '';
    return (
      <div className="app-board" ref={board}>
        <p className="app-board__said" role="status">{said}</p>
        {STATE_COLS.map((col, i) => {
          const colRows = rows.filter((r) => toDisplayRow(r, lookups).state === col.key);
          return (
            <div key={col.key} data-col={col.key} className={`app-col${over === col.key ? ' drag-over' : ''}`}>
              <div className="app-col__head">
                <Badge variant={col.badgeVariant} dot pill>
                  {col.label}
                </Badge>
                <span className="app-count"><Rolling value={colRows.length} /></span>
              </div>
              <div className="app-col__body">
                {colRows.map((row) => (
                  <BoardCard key={row.id} row={row} today={today} ctx={ctx} lookups={lookups} move={moveOf(row, i)} />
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
