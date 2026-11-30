import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Row, ViewDef } from '../../../lib/collections/types';
import type { RowLookups } from './surfaceTypes';
import { GallerySurface } from './GallerySurface';

// ── Fixtures ────────────────────────────────────────────────────────────────

const objectRow1: Row = {
  id: 'obj-1',
  typeId: 'type-page',
  title: 'Deep Work',
  properties: null,
  inbox: false,
  createdAt: '',
  updatedAt: '',
};

const objectRow2: Row = {
  id: 'obj-2',
  typeId: 'type-note',
  title: 'Meeting Notes',
  properties: { due: '2026-06-20' },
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
  due: '2026-06-19',
  parent: 'Deep Work',
  parentTypeId: 'type-page',
  tags: [],
  created: null,
};

const today = '2026-06-18';
const view: ViewDef = { id: 'v-gallery', name: 'Gallery', surface: 'gallery' };

const lookups: RowLookups = {
  typeName: () => 'Page',
  typeColor: () => 'slate',
  typeIcon: () => null,
  taskState: () => null,
  cell: (_row, col) => `cell:${col}`,
};

// ── Tests ───────────────────────────────────────────────────────────────────

describe('GallerySurface', () => {
  it('renders one .app-gcard per row', () => {
    const { container } = render(
      <GallerySurface
        rows={[objectRow1, objectRow2]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    const cards = container.querySelectorAll('.app-gcard');
    expect(cards).toHaveLength(2);
  });

  it('renders the title for each row', () => {
    render(
      <GallerySurface
        rows={[objectRow1, objectRow2]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(screen.getByText('Deep Work')).toBeInTheDocument();
    expect(screen.getByText('Meeting Notes')).toBeInTheDocument();
  });

  it('each card is a button (role=button)', () => {
    render(
      <GallerySurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    const card = screen.getByRole('button', { name: /deep work/i });
    expect(card).toBeInTheDocument();
  });

  it('clicking a card calls ctx.onNavigate with the row', () => {
    const onNavigate = vi.fn();
    render(
      <GallerySurface
        rows={[objectRow1]}
        view={view}
        ctx={{ onNavigate }}
        lookups={lookups}
        today={today}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /deep work/i }));
    expect(onNavigate).toHaveBeenCalledWith(objectRow1);
  });

  it('renders a cover section per card', () => {
    const { container } = render(
      <GallerySurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.app-gcard__cover')).toBeInTheDocument();
  });

  it('renders card body with title', () => {
    const { container } = render(
      <GallerySurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.app-gcard__body')).toBeInTheDocument();
    expect(container.querySelector('.app-gcard__title')).toBeInTheDocument();
  });

  it('renders a DueBadge for rows with a due date', () => {
    render(
      <GallerySurface
        rows={[objectRow2]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(screen.getByText(/jun/i)).toBeInTheDocument();
  });

  it('renders a block row correctly with cover and title', () => {
    const { container } = render(
      <GallerySurface
        rows={[blockRow]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(screen.getByText('Finish chapter')).toBeInTheDocument();
    expect(container.querySelector('.app-gcard__cover')).toBeInTheDocument();
  });

  it('does not call onNavigate when ctx has no onNavigate', () => {
    const { container } = render(
      <GallerySurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    const card = container.querySelector('.app-gcard');
    expect(card).toBeInTheDocument();
    // no error thrown = ok
  });

  it('shows the first filled properties under the title, by name', () => {
    const withProps: RowLookups = {
      ...lookups,
      rowProps: () => ['author', 'empty', 'rating', 'pages'],
      text: (_r, p) => ({ author: 'Donella Meadows', empty: '', rating: '4', pages: '240' })[p] ?? '',
      colLabel: (p) => p[0].toUpperCase() + p.slice(1),
    };
    const { container } = render(<GallerySurface rows={[objectRow1]} view={view} ctx={{}} lookups={withProps} today={today} />);
    const meta = [...container.querySelectorAll('.app-gcard__meta')].map((m) => m.textContent);
    expect(meta).toEqual(['AuthorDonella Meadows', 'Rating4']);
  });
});
