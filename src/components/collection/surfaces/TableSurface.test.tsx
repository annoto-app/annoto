import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Row, ViewDef } from '../../../lib/collections/types';
import type { RowLookups } from './surfaceTypes';
import { TableSurface } from './TableSurface';

// ── Fixtures ────────────────────────────────────────────────────────────────

const objectRow: Row = {
  id: 'obj-1',
  typeId: 'type-page',
  title: 'Deep Work',
  properties: null,
  inbox: false,
  createdAt: '',
  updatedAt: '',
};

const blockRow: Row = {
  id: 'blk-1',
  entity: 'block',
  objectId: 'obj-1',
  title: 'Finish chapter',
  state: 'open',
  checked: false,
  due: '2026-06-25',
  parent: 'Deep Work',
  parentTypeId: 'type-page',
  tags: [],
  created: null,
};

const view: ViewDef = { id: 'v1', name: 'Table', surface: 'table', cols: ['title', 'type', 'due'] };
const today = '2026-06-18';

const lookups: RowLookups = {
  typeName: () => 'Page',
  typeColor: () => 'slate',
  typeIcon: () => null,
  taskState: () => null,
  cell: (_row, col) => `cell:${col}`,
};

// ── Tests ───────────────────────────────────────────────────────────────────

describe('TableSurface', () => {
  it('renders header cells from view.cols', () => {
    render(
      <TableSurface rows={[objectRow]} view={view} ctx={{}} lookups={lookups} today={today} />
    );
    expect(screen.getByText('Title')).toBeInTheDocument();
    expect(screen.getByText('Type')).toBeInTheDocument();
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('gives a day the room it needs on one line, in a narrow window too', () => {
    const dated: RowLookups = { ...lookups, isDate: (col) => col === 'due-prop' };
    const { container } = render(
      <TableSurface rows={[objectRow]} view={{ ...view, cols: ['title', 'type', 'due-prop'] }} ctx={{}} lookups={dated} today={today} />
    );
    expect(container.querySelector<HTMLElement>('.app-table')!.style.getPropertyValue('--_cols')).toBe('minmax(0, 2.4fr) minmax(0, 1fr) minmax(min(92px, 33%), 1fr)');
    expect(screen.getByText('cell:due-prop')).toHaveClass('app-td--date');
    expect(screen.getByText('Page').closest('.app-td')).not.toHaveClass('app-td--date');
  });

  it('renders default cols (title/type/due) when view.cols is absent', () => {
    const viewNoCols: ViewDef = { id: 'v2', name: 'Table', surface: 'table' };
    render(
      <TableSurface rows={[objectRow]} view={viewNoCols} ctx={{}} lookups={lookups} today={today} />
    );
    expect(screen.getByText('Title')).toBeInTheDocument();
    expect(screen.getByText('Type')).toBeInTheDocument();
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('shows the properties of the rows’ one type when no columns are chosen', () => {
    const typed: RowLookups = { ...lookups, rowProps: () => ['author', 'rating'], colLabel: (col) => col };
    render(<TableSurface rows={[objectRow]} view={{ id: 'v2', name: 'Table', surface: 'table' }} ctx={{}} lookups={typed} today={today} />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['title', 'author', 'rating']);
  });

  it('keeps those columns to the first five, so each has room', () => {
    const typed: RowLookups = { ...lookups, rowProps: () => ['a', 'b', 'c', 'd', 'e', 'f', 'g'], colLabel: (col) => col };
    render(<TableSurface rows={[objectRow]} view={{ id: 'v2', name: 'Table', surface: 'table' }} ctx={{}} lookups={typed} today={today} />);
    expect(screen.getAllByRole('columnheader')).toHaveLength(6);
  });

  it('renders the row title text', () => {
    render(
      <TableSurface rows={[objectRow]} view={view} ctx={{}} lookups={lookups} today={today} />
    );
    expect(screen.getByText('Deep Work')).toBeInTheDocument();
  });

  it('clicking the title calls ctx.onNavigate', () => {
    const onNavigate = vi.fn();
    render(
      <TableSurface
        rows={[objectRow]}
        view={view}
        ctx={{ onNavigate }}
        lookups={lookups}
        today={today}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /deep work/i }));
    expect(onNavigate).toHaveBeenCalledWith(objectRow);
  });

  it('block row with onToggle renders a checkbox', () => {
    const onToggle = vi.fn();
    render(
      <TableSurface
        rows={[blockRow]}
        view={view}
        ctx={{ onToggle }}
        lookups={lookups}
        today={today}
      />
    );
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  it('done block row title has the done class', () => {
    const doneBlock: Row = { ...blockRow, id: 'blk-done', state: 'done' } as Row;
    render(
      <TableSurface
        rows={[doneBlock]}
        view={view}
        ctx={{ onToggle: vi.fn() }}
        lookups={lookups}
        today={today}
      />
    );
    const title = screen.getByText('Finish chapter');
    expect(title.className).toContain('done');
  });

  it('calls lookups.cell for non-standard columns', () => {
    const customView: ViewDef = {
      id: 'v3',
      name: 'Custom',
      surface: 'table',
      cols: ['title', 'custom-prop'],
    };
    const cell = vi.fn().mockReturnValue('cell-value');
    const customLookups: RowLookups = { ...lookups, cell };
    render(
      <TableSurface
        rows={[objectRow]}
        view={customView}
        ctx={{}}
        lookups={customLookups}
        today={today}
      />
    );
    expect(cell).toHaveBeenCalledWith(objectRow, 'custom-prop');
    expect(screen.getByText('cell-value')).toBeInTheDocument();
  });

  it('type cell shows type name for object row', () => {
    render(
      <TableSurface rows={[objectRow]} view={view} ctx={{}} lookups={lookups} today={today} />
    );
    expect(screen.getByText('Page')).toBeInTheDocument();
  });

  it('keeps table rows as grid rows and marks the leaving row', () => {
    const { container } = render(
      <TableSurface
        rows={[objectRow]}
        view={view}
        ctx={{ leaving: new Set(['obj-1']) }}
        lookups={lookups}
        today={today}
      />
    );
    // Data rows are .app-tr (grid) only — NOT .app-srow, whose display:flex would
    // override the grid and break column alignment.
    const row = container.querySelector('.app-tr:not(.app-tr--head)');
    expect(row).toBeTruthy();
    expect(row?.className).toContain('app-tr--leave');
    expect(row?.className).not.toContain('app-srow');
  });
});
