import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TimelineSurface } from './TimelineSurface';
import type { SurfaceProps, SurfaceCtx, RowLookups } from './surfaceTypes';
import type { Row } from '../../../lib/collections/types';

const TODAY = '2026-06-18';

function makeRow(id: string, due: string | null): Row {
  return {
    id,
    typeId: 'type-page',
    title: `Item ${id}`,
    properties: due ? { due } : {},
  } as unknown as Row;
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

describe('TimelineSurface', () => {
  it('renders a dot for each dated row', () => {
    const rows = [makeRow('r1', '2026-06-20'), makeRow('r2', '2026-06-22')];
    const { container } = render(<TimelineSurface {...makeSurfaceProps(rows)} />);
    const dots = container.querySelectorAll('.app-timeline__dot');
    expect(dots.length).toBe(2);
  });

  it('shows the "N without a date" footer for undated rows', () => {
    const rows = [
      makeRow('r1', '2026-06-20'),
      makeRow('r2', null),
      makeRow('r3', null),
    ];
    render(<TimelineSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('2 without a date')).toBeTruthy();
  });

  it('does not render footer when all rows have dates', () => {
    const rows = [makeRow('r1', '2026-06-20')];
    render(<TimelineSurface {...makeSurfaceProps(rows)} />);
    expect(screen.queryByText(/without a date/)).toBeNull();
  });

  it('renders row titles for dated rows', () => {
    const rows = [makeRow('r1', '2026-06-20')];
    render(<TimelineSurface {...makeSurfaceProps(rows)} />);
    expect(screen.getByText('Item r1')).toBeTruthy();
  });

  it('positions dot within 0-100% range', () => {
    // Window is today-6 to today+24 (30 days total)
    // today = 2026-06-18; window start = 2026-06-12; window end = 2026-07-12
    // r1 due 2026-06-18 (today) = day 6 out of 30 = 20%
    const rows = [makeRow('r1', TODAY)];
    const { container } = render(<TimelineSurface {...makeSurfaceProps(rows)} />);
    const dot = container.querySelector('.app-timeline__dot') as HTMLElement;
    const leftStr = dot?.style.left;
    const pct = parseFloat(leftStr ?? '0');
    expect(pct).toBeGreaterThanOrEqual(0);
    expect(pct).toBeLessThanOrEqual(100);
  });

  it('renders axis with start and end date labels', () => {
    const { container } = render(<TimelineSurface {...makeSurfaceProps([])} />);
    const axis = container.querySelector('.app-timeline__axis');
    expect(axis).toBeTruthy();
    // Should have at least two spans for start/end labels
    const spans = axis?.querySelectorAll('span');
    expect(spans && spans.length >= 2).toBe(true);
  });
});
