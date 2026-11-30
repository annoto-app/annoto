import type { CollectionDef } from './types';

/** Built-in collections seeded once into collection_defs (stable ids → idempotent).
 *  Inbox filters the stored `inbox` flag (single source of truth); Tasks queries ALL todo blocks —
 *  surfaces do the state grouping (agenda's trailing Done section, board's Done column), so done
 *  tasks stay reachable instead of vanishing. Per-type collections are built on demand (not seeded). */
export const BUILTIN_COLLECTIONS: CollectionDef[] = [
  {
    id: 'inbox', name: 'Inbox', icon: 'inbox', color: null,
    source: { entity: 'object', typeIds: 'any' },
    filter: { id: 'g-inbox', op: 'and', rules: [{ id: 'r-inbox', prop: 'inbox', cmp: 'checked' }] },
    views: [
      { id: 'v-table', name: 'Table', surface: 'table', cols: ['title', 'type', 'created'] },
      { id: 'v-list', name: 'List', surface: 'list' },
    ],
  },
  {
    id: 'tasks', name: 'Tasks', icon: 'check-square', color: 'green',
    source: { entity: 'block' },
    filter: { id: 'g-tasks', op: 'and', rules: [] },
    views: [
      { id: 'v-agenda', name: 'Agenda', surface: 'agenda' },
      { id: 'v-board', name: 'Board', surface: 'board', group: ['state'] },
      { id: 'v-table', name: 'Table', surface: 'table', cols: ['title', 'parent', 'due'] },
    ],
  },
];
