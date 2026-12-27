import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Row, ViewDef } from '../../../lib/collections/types';
import type { RowLookups } from './surfaceTypes';
import { createWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../../stores/WorkspaceContext';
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

    it('cards stay put when the board cannot move rows', () => {
      const { container } = render(<BoardSurface rows={[openBlock]} view={blockView} ctx={{}} lookups={lookups} today={today} />);
      expect(container.querySelector('.app-bcard')).not.toHaveClass('app-bcard--moves');
      expect(screen.getByRole('button', { name: /write draft/i })).not.toHaveAttribute('aria-keyshortcuts');
    });

    describe('carrying a card', () => {
      // jsdom lays nothing out: the column under the pointer is said here.
      let under: Element | null = null;
      beforeEach(() => { under = null; document.elementFromPoint = () => under; });
      afterEach(async () => {
        delete (document as { elementFromPoint?: unknown }).elementFromPoint;
        document.querySelectorAll('.is-carried').forEach((n) => n.remove()); // these boards never hear of the move
        await new Promise((done) => { setTimeout(done); }); // the click a release makes has passed
      });
      const pointer = (el: EventTarget, type: string, clientX: number) => fireEvent(el as Element, new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 }));
      const board = () => {
        const onMove = vi.fn();
        const onNavigate = vi.fn();
        const { container } = render(<BoardSurface rows={[openBlock, doingBlock]} view={blockView} ctx={{ onMove, onNavigate }} lookups={lookups} today={today} />);
        const open = screen.getByRole('button', { name: /write draft/i });
        return { onMove, onNavigate, open, card: open.closest('.app-bcard')!, cols: [...container.querySelectorAll('.app-col')] };
      };
      const carried = () => document.querySelector('.is-carried');

      it('puts it in the column it is let go over, and does not open it', () => {
        const { onMove, onNavigate, open, card, cols } = board();
        pointer(open, 'pointerdown', 10);
        pointer(window, 'pointermove', 12);
        expect(carried()).toBeNull(); // a shaky click is still a click
        under = cols[2];
        pointer(window, 'pointermove', 300);
        expect(carried()).toHaveStyle({ translate: '290px 0px' });
        expect(card).toHaveClass('is-dragging');
        expect(cols[2]).toHaveClass('drag-over');
        pointer(window, 'pointerup', 300);
        fireEvent.click(open);
        expect(onMove).toHaveBeenCalledExactlyOnceWith(openBlock, 'done');
        expect(onNavigate).not.toHaveBeenCalled();
        expect(cols[2]).not.toHaveClass('drag-over');
      });

      it.each([['back over its own column', 0, 'pointerup'], ['outside the board', -1, 'pointerup']])('%s, it goes back', (_, col, last) => {
        const { onMove, open, cols, card } = board();
        pointer(open, 'pointerdown', 10);
        under = cols[col] ?? null;
        pointer(window, 'pointermove', 100);
        pointer(window, last, 100);
        expect(onMove).not.toHaveBeenCalled();
        expect(carried()).toBeNull();
        expect(card).not.toHaveClass('is-dragging');
      });

      it('Esc puts it back', async () => {
        const { onMove, onNavigate, open, cols } = board();
        pointer(open, 'pointerdown', 10);
        under = cols[2];
        pointer(window, 'pointermove', 300);
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(carried()).toBeNull();
        // Let go over the card itself: the click that makes does not open it, the next one does.
        pointer(open, 'pointerup', 10);
        fireEvent.click(open);
        expect(onMove).not.toHaveBeenCalled();
        expect(onNavigate).not.toHaveBeenCalled();
        await new Promise((done) => { setTimeout(done); });
        fireEvent.click(open);
        expect(onNavigate).toHaveBeenCalledOnce();
      });
    });

    it('Alt+→ moves the card on from the keyboard, says so and keeps the focus on it; at the end it stays', () => {
      const onMove = vi.fn();
      const props = { view: blockView, ctx: { onMove }, lookups, today };
      const { rerender } = render(<BoardSurface rows={[openBlock]} {...props} />);
      const card = () => screen.getByRole('button', { name: /write draft/i });
      card().focus();
      fireEvent.keyDown(card(), { key: 'ArrowLeft', altKey: true });
      fireEvent.keyDown(card(), { key: 'ArrowRight' });
      expect(onMove).not.toHaveBeenCalled();
      fireEvent.keyDown(card(), { key: 'ArrowRight', altKey: true });
      expect(onMove).toHaveBeenCalledExactlyOnceWith(openBlock, 'doing');
      expect(screen.getByRole('status')).toBeEmptyDOMElement(); // not there yet
      rerender(<BoardSurface rows={[{ ...openBlock, state: 'doing' } as Row]} {...props} />);
      expect(screen.getByRole('status')).toHaveTextContent('Write draft: Doing');
      expect(card()).toHaveFocus();
    });

    it('Alt+→ in a card’s date picker is not a move of the card', () => {
      const onMove = vi.fn();
      const store = createWorkspaceStore({} as never, 'page');
      render(<WorkspaceProvider store={store}><BoardSurface rows={[doingBlock]} view={blockView} ctx={{ onMove, moveDate: () => async () => {} }} lookups={lookups} today={today} /></WorkspaceProvider>);
      fireEvent.click(document.querySelector('.date-btn')!);
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Due date' }), { key: 'ArrowRight', altKey: true });
      expect(onMove).not.toHaveBeenCalled();
    });

    it('a move that comes late does not take the focus from where one is writing', () => {
      const props = { view: blockView, ctx: { onMove: vi.fn() }, lookups, today };
      const field = document.createElement('input');
      document.body.append(field);
      const { rerender } = render(<BoardSurface rows={[openBlock]} {...props} />);
      const card = screen.getByRole('button', { name: /write draft/i });
      card.focus();
      fireEvent.keyDown(card, { key: 'ArrowRight', altKey: true });
      field.focus();
      rerender(<BoardSurface rows={[{ ...openBlock, state: 'doing' } as Row]} {...props} />);
      expect(field).toHaveFocus();
      field.remove();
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
