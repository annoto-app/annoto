import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Row, ViewDef } from '../../../lib/collections/types';
import type { RowLookups } from './surfaceTypes';
import { ListSurface } from './ListSurface';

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
  due: '2026-06-20',
  parent: 'Deep Work',
  parentTypeId: 'type-page',
  tags: [],
  created: null,
};

const doneBlockRow: Row = {
  id: 'blk-2',
  entity: 'block',
  objectId: 'obj-1',
  title: 'Already done',
  state: 'done',
  checked: true,
  due: null,
  parent: 'Deep Work',
  parentTypeId: 'type-page',
  tags: [],
  created: null,
};

const view: ViewDef = { id: 'v1', name: 'List', surface: 'list' };
const today = '2026-06-18';

const lookups: RowLookups = {
  typeName: () => 'Page',
  typeColor: () => 'slate',
  typeIcon: () => null,
  taskState: () => null,
  cell: (_row, col) => `cell:${col}`,
};

// ── Tests ───────────────────────────────────────────────────────────────────

describe('ListSurface', () => {
  it('renders title text for an object row', () => {
    render(
      <ListSurface rows={[objectRow]} view={view} ctx={{}} lookups={lookups} today={today} />
    );
    expect(screen.getByText('Deep Work')).toBeInTheDocument();
  });

  it('clicking the title calls ctx.onNavigate', () => {
    const onNavigate = vi.fn();
    render(
      <ListSurface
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

  it('renders title as a span (not button) when no onNavigate', () => {
    render(
      <ListSurface rows={[objectRow]} view={view} ctx={{}} lookups={lookups} today={today} />
    );
    const el = screen.getByText('Deep Work');
    expect(el.tagName).toBe('SPAN');
  });

  it('block row with onToggle renders a checkbox', () => {
    const onToggle = vi.fn();
    render(
      <ListSurface
        rows={[blockRow]}
        view={view}
        ctx={{ onToggle }}
        lookups={lookups}
        today={today}
      />
    );
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  it('block row without onToggle does not render a checkbox', () => {
    render(
      <ListSurface rows={[blockRow]} view={view} ctx={{}} lookups={lookups} today={today} />
    );
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('done row title has the done class', () => {
    const onToggle = vi.fn();
    render(
      <ListSurface
        rows={[doneBlockRow]}
        view={view}
        ctx={{ onToggle }}
        lookups={lookups}
        today={today}
      />
    );
    const title = screen.getByText('Already done');
    expect(title.className).toContain('done');
  });

  it('renders a type label chip', () => {
    render(
      <ListSurface rows={[objectRow]} view={view} ctx={{}} lookups={lookups} today={today} />
    );
    expect(screen.getByText('Page')).toBeInTheDocument();
  });

  it('applies app-srow--leave class when ctx.leaving matches row id', () => {
    const { container } = render(
      <ListSurface
        rows={[objectRow]}
        view={view}
        ctx={{ leaving: new Set(['obj-1']) }}
        lookups={lookups}
        today={today}
      />
    );
    const row = container.querySelector('.app-srow');
    expect(row?.className).toContain('app-srow--leave');
  });

  it('renders a DueBadge for a block row with a due date', () => {
    render(
      <ListSurface
        rows={[blockRow]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    // Due date is "Jun 20" - just check for some date text
    expect(screen.getByText(/jun/i)).toBeInTheDocument();
  });

  it('object row with state renders a checkbox; clicking calls ctx.onToggle with the row', () => {
    const onToggle = vi.fn();
    const taskLookups: RowLookups = { ...lookups, taskState: () => 'open' };
    render(
      <ListSurface
        rows={[objectRow]}
        view={view}
        ctx={{ onToggle }}
        lookups={taskLookups}
        today={today}
      />
    );
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).toBeInTheDocument();
    fireEvent.click(checkbox);
    expect(onToggle).toHaveBeenCalledWith(objectRow);
  });
});
