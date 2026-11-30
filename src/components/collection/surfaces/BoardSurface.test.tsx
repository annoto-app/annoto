import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Row, ViewDef } from '../../../lib/collections/types';
import type { RowLookups } from './surfaceTypes';
import { BoardSurface } from './BoardSurface';

// ── Fixtures ────────────────────────────────────────────────────────────────

const openBlock: Row = {
  id: 'blk-open',
  entity: 'block',
  objectId: 'obj-1',
  title: 'Write draft',
  state: 'open',
  checked: false,
  due: null,
  parent: 'Project Alpha',
  parentTypeId: 'type-page',
  tags: [],
  created: null,
};

const doingBlock: Row = {
  id: 'blk-doing',
  entity: 'block',
  objectId: 'obj-1',
  title: 'Review code',
  state: 'doing',
  checked: false,
  due: '2026-06-20',
  parent: 'Project Alpha',
  parentTypeId: 'type-page',
  tags: [],
  created: null,
};

// No 'done' block — used to verify empty column still renders

const objectRow: Row = {
  id: 'obj-1',
  typeId: 'type-page',
  title: 'Deep Work',
  properties: { status: 'In Progress' },
  inbox: false,
  createdAt: '',
  updatedAt: '',
};

const today = '2026-06-18';

const lookups: RowLookups = {
  typeName: () => 'Page',
  typeColor: () => 'slate',
  typeIcon: () => null,
  taskState: () => null,
  cell: (_row, col) => `cell:${col}`,
};

const blockView: ViewDef = { id: 'v-board', name: 'Board', surface: 'board' };
const objectView: ViewDef = { id: 'v-board-obj', name: 'Board', surface: 'board', group: ['status'] };

// ── Tests ───────────────────────────────────────────────────────────────────

describe('BoardSurface', () => {
  describe('block rows — fixed 3-state columns', () => {
    it('always renders all three state columns (To do / Doing / Done)', () => {
      render(
        <BoardSurface
          rows={[openBlock, doingBlock]}
          view={blockView}
          ctx={{}}
          lookups={lookups}
          today={today}
        />
      );
      expect(screen.getByText('To do')).toBeInTheDocument();
      expect(screen.getByText('Doing')).toBeInTheDocument();
      expect(screen.getByText('Done')).toBeInTheDocument();
    });

    it('renders a card with the block title in the correct column', () => {
      render(
        <BoardSurface
          rows={[openBlock]}
          view={blockView}
          ctx={{}}
          lookups={lookups}
          today={today}
        />
      );
      expect(screen.getByText('Write draft')).toBeInTheDocument();
    });

    it('renders the Done column even when it is empty', () => {
      const { container } = render(
        <BoardSurface
          rows={[openBlock, doingBlock]}
          view={blockView}
          ctx={{}}
          lookups={lookups}
          today={today}
        />
      );
      const cols = container.querySelectorAll('.app-col');
      expect(cols).toHaveLength(3);
    });

    it('clicking a card calls ctx.onNavigate with the row', () => {
      const onNavigate = vi.fn();
      render(
        <BoardSurface
          rows={[openBlock]}
          view={blockView}
          ctx={{ onNavigate }}
          lookups={lookups}
          today={today}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: /write draft/i }));
      expect(onNavigate).toHaveBeenCalledWith(openBlock);
    });

    it('card is a button (role=button)', () => {
      render(
        <BoardSurface
          rows={[openBlock]}
          view={blockView}
          ctx={{}}
          lookups={lookups}
          today={today}
        />
      );
      const card = screen.getByRole('button', { name: /write draft/i });
      expect(card).toBeInTheDocument();
    });

    it('the status checkbox is its own control, named after the task, not nested in the card button', () => {
      const onToggle = vi.fn();
      const onNavigate = vi.fn();
      render(<BoardSurface rows={[openBlock]} view={blockView} ctx={{ onToggle, onNavigate }} lookups={lookups} today={today} />);
      const check = screen.getByRole('checkbox', { name: /write draft/i });
      expect(check.closest('button')).toBeNull();
      fireEvent.click(check);
      expect(onToggle).toHaveBeenCalledWith(openBlock);
      expect(onNavigate).not.toHaveBeenCalled();
    });

    it('cards are not draggable when the board cannot move rows', () => {
      const { container } = render(<BoardSurface rows={[openBlock]} view={blockView} ctx={{}} lookups={lookups} today={today} />);
      expect(container.querySelector('.app-bcard')).not.toHaveAttribute('draggable');
    });

    it('dragging a card onto another state column moves it there', () => {
      const onMove = vi.fn();
      const { container } = render(<BoardSurface rows={[openBlock, doingBlock]} view={blockView} ctx={{ onMove }} lookups={lookups} today={today} />);
      const card = screen.getByRole('button', { name: /write draft/i }).closest('.app-bcard')!;
      const [todoCol, , doneCol] = Array.from(container.querySelectorAll('.app-col'));
      expect(card).toHaveAttribute('draggable', 'true');
      fireEvent.dragStart(card);
      fireEvent.dragOver(doneCol);
      expect(doneCol).toHaveClass('drag-over');
      fireEvent.drop(doneCol);
      expect(onMove).toHaveBeenCalledWith(openBlock, 'done');
      expect(doneCol).not.toHaveClass('drag-over');
      // Dropping back on its own column is a no-op.
      fireEvent.dragStart(card);
      fireEvent.drop(todoCol);
      expect(onMove).toHaveBeenCalledTimes(1);
    });
  });

  describe('object rows — group by prop', () => {
    it('renders grouped columns by the group prop cell value', () => {
      const lookupsWithCell: RowLookups = {
        ...lookups,
        cell: (_row, _col) => 'In Progress',
      };
      render(
        <BoardSurface
          rows={[objectRow]}
          view={objectView}
          ctx={{}}
          lookups={lookupsWithCell}
          today={today}
        />
      );
      expect(screen.getByText('Deep Work')).toBeInTheDocument();
    });

    it('orders label columns by the label choices and names the empty column', () => {
      const row = (id: string, status: string): Row => ({ ...objectRow, id, title: id, properties: { status } });
      const labelLookups: RowLookups = {
        ...lookups,
        text: (r) => String((r as unknown as { properties: { status: string } }).properties.status),
        choices: () => ['Todo', 'Doing', 'Done'],
        colLabel: () => 'Status',
      };
      render(
        <BoardSurface
          rows={[row('a', 'Done'), row('b', ''), row('c', 'Todo'), row('d', 'Doing')]}
          view={objectView}
          ctx={{}}
          lookups={labelLookups}
          today={today}
        />
      );
      const heads = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
      expect(heads).toEqual(['Todo', 'Doing', 'Done', 'No Status']);
    });

    it('clicking an object card calls ctx.onNavigate', () => {
      const onNavigate = vi.fn();
      render(
        <BoardSurface
          rows={[objectRow]}
          view={objectView}
          ctx={{ onNavigate }}
          lookups={lookups}
          today={today}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: /deep work/i }));
      expect(onNavigate).toHaveBeenCalledWith(objectRow);
    });
  });
});
