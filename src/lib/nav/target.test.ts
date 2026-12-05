import { describe, it, expect } from 'vitest';
import { targetKey, type ViewTarget } from './target';

describe('targetKey', () => {
  it('encodes id-bearing kinds', () => {
    expect(targetKey({ kind: 'object', objectId: 'o1' })).toBe('object:o1');
    expect(targetKey({ kind: 'day', date: '2026-06-15' })).toBe('day:2026-06-15');
    expect(targetKey({ kind: 'week', start: '2026-11-30' })).toBe('week:2026-11-30');
    expect(targetKey({ kind: 'tag', tagId: 't1' })).toBe('tag:t1');
    expect(targetKey({ kind: 'collection', collectionId: 'c1' })).toBe('collection:c1');
  });
  it('encodes singleton kinds by kind', () => {
    for (const kind of ['calendar', 'home', 'tasks', 'inbox'] as const) {
      expect(targetKey({ kind } as ViewTarget)).toBe(kind);
    }
  });
  it('Settings is one tab whichever section it shows', () => {
    expect(targetKey({ kind: 'settings', section: 'ai' })).toBe('settings');
    expect(targetKey({ kind: 'settings' })).toBe('settings');
  });
});
