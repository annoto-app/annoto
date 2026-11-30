import { describe, it, expect } from 'vitest';
import type {
  CollectionDef, FilterTree, BlockRow, EngineData, ViewDef, PropMeta,
} from './types';

describe('collections/types', () => {
  it('a CollectionDef literal type-checks and round-trips its fields', () => {
    const view: ViewDef = { id: 'v1', name: 'Table', surface: 'table', cols: ['title', 'type'] };
    const filter: FilterTree = {
      id: 'g1', op: 'and',
      rules: [{ id: 'r1', prop: 'type', cmp: 'is', value: 'page' }],
    };
    const def: CollectionDef = {
      id: 'c1', name: 'Pages', icon: 'file-text', color: 'slate',
      source: { entity: 'object', typeIds: ['page'] }, filter, views: [view],
    };
    expect(def.views[0].surface).toBe('table');
    expect(def.filter.rules.length).toBe(1);
  });

  it('BlockRow and EngineData shapes are usable', () => {
    const row: BlockRow = {
      id: 'b1', entity: 'block', objectId: 'o1', title: 'do it',
      state: 'open', checked: false, due: null, parent: 'Daily', parentTypeId: 'daily',
      tags: [], created: null,
    };
    const meta: PropMeta = { id: 'state', label: 'State', kind: 'checkbox' };
    const data: EngineData = { objects: [], blocks: [row], tagsByObject: new Map() };
    expect(data.blocks[0].state).toBe('open');
    expect(meta.kind).toBe('checkbox');
  });
});
