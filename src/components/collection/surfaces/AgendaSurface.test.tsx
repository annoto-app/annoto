import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AgendaSurface } from './AgendaSurface';
import type { SurfaceProps, SurfaceCtx, RowLookups } from './surfaceTypes';
import type { Row } from '../../../lib/collections/types';

const TODAY = '2026-06-18';

// Minimal AnnotoObject-shaped rows
function makeRow(id: string, due: string | null): Row {
  return {
    id,
    typeId: 'type-page',
    title: `Item ${id}`,
    properties: due ? { due } : {},
  } as unknown as Row;
}

// Todo block projected as a queryable row
function makeBlockRow(id: string, due: string | null, state: 'open' | 'doing' | 'done'): Row {
  return {
    id, entity: 'block', objectId: `obj-${id}`, title: `Task ${id}`,
    state, checked: state === 'done', due,
    parent: 'Some page', parentTypeId: 'type-page', tags: [], created: null,
  } as Row;
}

const lookups: RowLookups = {
  typeName: () => 'Page',
  typeColor: () => 'slate',
  typeIcon: () => null,
  taskState: () => null,
  cell: () => null,
};

const ctx: SurfaceCtx = {
  onNavigate: vi.fn(),
};

function makeSurfaceProps(rows: Row[]): SurfaceProps {
  return { rows, view: {} as SurfaceProps['view'], ctx, lookups, today: TODAY };
}

describe('AgendaSurface', () => {
  it('renders a past-due row under the Overdue bucket', () => {
    const rows = [makeRow('r1', '2026-06-10')];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('Item r1')).toBeTruthy();
  });

  it('renders a today row under the Today bucket', () => {
    const rows = [makeRow('r2', TODAY)];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Item r2')).toBeTruthy();
  });

  it('renders a future row under the Upcoming bucket', () => {
    const rows = [makeRow('r3', '2026-06-25')];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('Upcoming')).toBeTruthy();
    expect(screen.getByText('Item r3')).toBeTruthy();
  });

  it('renders a null-due row under No date bucket', () => {
    const rows = [makeRow('r4', null)];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('No date')).toBeTruthy();
    expect(screen.getByText('Item r4')).toBeTruthy();
  });

  it('drops empty buckets — no Today heading if no today rows', () => {
    const rows = [makeRow('r5', '2026-06-10')]; // only overdue
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.queryByText('Today')).toBeNull();
    expect(screen.queryByText('Upcoming')).toBeNull();
    expect(screen.queryByText('No date')).toBeNull();
  });

  it('does not show Overdue heading when all rows are future', () => {
    const rows = [makeRow('r6', '2026-07-01')];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.queryByText('Overdue')).toBeNull();
    expect(screen.getByText('Upcoming')).toBeTruthy();
  });

  it('puts a done task in the trailing Done bucket, never Overdue — even with a past due', () => {
    const rows = [makeBlockRow('t1', '2026-06-10', 'done')];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('Done')).toBeTruthy();
    expect(screen.queryByText('Overdue')).toBeNull();
    expect(screen.getByText('Task t1')).toBeTruthy();
  });

  it('keeps open and doing tasks in the due buckets, not Done', () => {
    const rows = [makeBlockRow('t2', '2026-06-10', 'open'), makeBlockRow('t3', TODAY, 'doing')];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('shows the count badge next to the bucket header', () => {
    const rows = [makeRow('a', '2026-06-10'), makeRow('b', '2026-06-09')];
    render(<AgendaSurface {...makeSurfaceProps(rows)} />);
    // count "2" should appear as a sibling to "Overdue"
    expect(screen.getByText('2')).toBeTruthy();
  });
});
