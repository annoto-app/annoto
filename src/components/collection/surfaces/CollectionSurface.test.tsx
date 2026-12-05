import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Row, ViewDef } from '../../../lib/collections/types';
import type { RowLookups } from './surfaceTypes';
import type { GroupNodeResult } from '../../../lib/collections/grouping';
import { CollectionSurface } from './CollectionSurface';

// ── Fixtures ─────────────────────────────────────────────────────────────────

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
  typeId: 'type-page',
  title: 'Atomic Habits',
  properties: null,
  inbox: false,
  createdAt: '',
  updatedAt: '',
};

const objectRow3: Row = {
  id: 'obj-3',
  typeId: 'type-note',
  title: 'Meeting Notes',
  properties: null,
  inbox: false,
  createdAt: '',
  updatedAt: '',
};

const lookups: RowLookups = {
  typeName: (typeId) => (typeId === 'type-page' ? 'Page' : 'Note'),
  typeColor: () => 'slate',
  typeIcon: () => null,
  taskState: () => null,
  cell: (_row, col) => `cell:${col}`,
};

const today = '2026-06-18';

// ── Test: (a) dispatches to the right surface by view.surface ────────────────

describe('CollectionSurface — dispatch', () => {
  it('renders .app-list items for surface=list', () => {
    const view: ViewDef = { id: 'v1', name: 'List', surface: 'list' };
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.app-list')).toBeInTheDocument();
  });

  it('renders .app-table for surface=table', () => {
    const view: ViewDef = { id: 'v2', name: 'Table', surface: 'table' };
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.app-table')).toBeInTheDocument();
  });

  it('renders .app-board for surface=board', () => {
    const view: ViewDef = { id: 'v3', name: 'Board', surface: 'board' };
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.app-board')).toBeInTheDocument();
  });

  it('renders .app-gallery for surface=gallery', () => {
    const view: ViewDef = { id: 'v4', name: 'Gallery', surface: 'gallery' };
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.app-gallery')).toBeInTheDocument();
  });

  it('renders .app-gcard elements inside gallery (smoke)', () => {
    const view: ViewDef = { id: 'v5', name: 'Gallery', surface: 'gallery' };
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    const cards = container.querySelectorAll('.app-gcard');
    expect(cards.length).toBe(2);
  });
});

// ── Test: (b) grouped render — 2 sections, list surface ──────────────────────

describe('CollectionSurface — grouped render', () => {
  const groupTree: GroupNodeResult[] = [
    {
      prop: 'typeId',
      key: 'Page',
      count: 2,
      rows: [objectRow1, objectRow2],
      children: null,
    },
    {
      prop: 'typeId',
      key: 'Note',
      count: 1,
      rows: [objectRow3],
      children: null,
    },
  ];

  const view: ViewDef = { id: 'v-grp', name: 'List', surface: 'list' };

  it('renders 2 group headers with their keys', () => {
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2, objectRow3]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
        group={groupTree}
      />
    );
    // Query within .app-group__h to avoid collision with type-chip labels
    const headers = container.querySelectorAll('.app-group__h');
    expect(headers.length).toBe(2);
    expect(headers[0].querySelector('.app-group__key')?.textContent).toBe('Page');
    expect(headers[1].querySelector('.app-group__key')?.textContent).toBe('Note');
  });

  it('renders .app-count badges with the correct counts', () => {
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2, objectRow3]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
        group={groupTree}
      />
    );
    const counts = container.querySelectorAll('.app-count');
    expect(counts.length).toBe(2);
    expect(counts[0].textContent).toBe('2');
    expect(counts[1].textContent).toBe('1');
  });

  it('renders .app-group sections for each group', () => {
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2, objectRow3]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
        group={groupTree}
      />
    );
    const groups = container.querySelectorAll('.app-group');
    expect(groups.length).toBe(2);
  });

  it('renders rows under their respective group sections', () => {
    render(
      <CollectionSurface
        rows={[objectRow1, objectRow2, objectRow3]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
        group={groupTree}
      />
    );
    expect(screen.getByText('Deep Work')).toBeInTheDocument();
    expect(screen.getByText('Atomic Habits')).toBeInTheDocument();
    expect(screen.getByText('Meeting Notes')).toBeInTheDocument();
  });

  it('renders rows via the leaf surface (list items present)', () => {
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2, objectRow3]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
        group={groupTree}
      />
    );
    // Each group renders a ListSurface → .app-srow per row
    const rows = container.querySelectorAll('.app-srow');
    expect(rows.length).toBe(3);
  });

  it('ignores group prop for surfaces other than list/table (renders flat gallery)', () => {
    const galleryView: ViewDef = { id: 'v-gal', name: 'Gallery', surface: 'gallery' };
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2, objectRow3]}
        view={galleryView}
        ctx={{}}
        lookups={lookups}
        today={today}
        group={groupTree}
      />
    );
    // No group divs — just flat gallery
    expect(container.querySelector('.app-group')).not.toBeInTheDocument();
    const cards = container.querySelectorAll('.app-gcard');
    expect(cards.length).toBe(3);
  });

  it('renders nested children recursively', () => {
    const nested: GroupNodeResult[] = [
      {
        prop: 'typeId',
        key: 'Page',
        count: 2,
        rows: null,
        children: [
          { prop: 'done', key: 'open', count: 1, rows: [objectRow1], children: null },
          { prop: 'done', key: 'closed', count: 1, rows: [objectRow2], children: null },
        ],
      },
    ];
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1, objectRow2]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
        group={nested}
      />
    );
    // 1 parent + 2 children = 3 .app-group elements
    const groups = container.querySelectorAll('.app-group');
    expect(groups.length).toBe(3);
    expect(screen.getByText('open')).toBeInTheDocument();
    expect(screen.getByText('closed')).toBeInTheDocument();
  });
});

// ── Test: (c) empty rows → empty state ───────────────────────────────────────

describe('CollectionSurface — empty state', () => {
  it('renders the empty state when rows is empty', () => {
    const view: ViewDef = { id: 'v-e', name: 'List', surface: 'list' };
    const { container } = render(
      <CollectionSurface
        rows={[]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.an-empty')).toBeInTheDocument();
  });

  it('shows a calm message in the empty state', () => {
    const view: ViewDef = { id: 'v-e2', name: 'List', surface: 'list' };
    render(
      <CollectionSurface
        rows={[]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(screen.getByText(/nothing here yet/i)).toBeInTheDocument();
  });

  it('does NOT render empty state when rows are present', () => {
    const view: ViewDef = { id: 'v-e3', name: 'List', surface: 'list' };
    const { container } = render(
      <CollectionSurface
        rows={[objectRow1]}
        view={view}
        ctx={{}}
        lookups={lookups}
        today={today}
      />
    );
    expect(container.querySelector('.an-empty')).not.toBeInTheDocument();
  });
});
