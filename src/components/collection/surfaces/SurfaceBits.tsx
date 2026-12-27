import type { ReactElement } from 'react';
import { TriCheckbox } from '../../ui/TriCheckbox';
import { DueButton } from '../../ui/DateButton';
import { EmptyState } from '../../ui/EmptyState';
import { Inbox } from '../../../lib/icons/ui';
import type { Row } from '../../../lib/collections/types';
import type { DisplayRow, SurfaceCtx } from './surfaceTypes';

export function SurfaceCheck({ row, d, ctx }: { row: Row; d: DisplayRow; ctx: SurfaceCtx }): ReactElement | null {
  if (!ctx.onToggle || !d.state) return null;
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <TriCheckbox state={d.state} onCycle={() => ctx.onToggle!(row)} ariaLabel={d.title || 'Untitled'} />
    </span>
  );
}

export function SurfaceTitle({ row, d, ctx }: { row: Row; d: DisplayRow; ctx: SurfaceCtx }): ReactElement {
  const cls = 'app-srow__t' + (d.done ? ' done' : '');
  // The line that runs through a row just done follows its words, not the whole cell.
  const text = d.done && ctx.leaving?.has(row.id) ? <span className="app-srow__x">{d.title}</span> : d.title;
  if (ctx.onNavigate && d.navable) {
    return <button type="button" className={cls + ' link'} onClick={() => ctx.onNavigate!(row)}>{text}</button>;
  }
  return <span className={cls}>{text}</span>;
}

/** A row's date: a button that moves it where the view can, words otherwise. */
export function SurfaceDue({ row, d, ctx, today }: { row: Row; d: DisplayRow; ctx: SurfaceCtx; today: string }): ReactElement | null {
  return <DueButton due={d.due} today={today} done={d.done} repeat={d.repeat} time={d.time} id={d.id} about={d.title || 'Untitled'} onPick={ctx.moveDate?.(row)} />;
}

/** A collection view with no rows: the same empty state in every surface, embedded or not. */
export function SurfaceEmpty(): ReactElement {
  return <EmptyState icon={<Inbox />} title="Nothing here yet" hint="Objects that match this collection show here." />;
}
