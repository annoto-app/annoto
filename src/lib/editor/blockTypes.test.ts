import { describe, it, expect } from 'vitest';
import { BLOCK_TYPES, markdownTrigger } from './blockTypes';

describe('blockTypes', () => {
  it('lists selectable block types with labels', () => {
    const types = BLOCK_TYPES.map((t) => t.type);
    expect(types).toEqual(
      expect.arrayContaining(['paragraph', 'heading', 'bullet', 'numbered', 'todo', 'quote', 'code', 'divider']),
    );
    expect(BLOCK_TYPES.every((t) => t.label.length > 0)).toBe(true);
  });

  it('maps heading markdown triggers with level', () => {
    expect(markdownTrigger('# ')).toEqual({ type: 'heading', attrs: { level: 1 } });
    expect(markdownTrigger('## ')).toEqual({ type: 'heading', attrs: { level: 2 } });
    expect(markdownTrigger('### ')).toEqual({ type: 'heading', attrs: { level: 3 } });
  });

  it('maps list, todo, quote, code, divider triggers', () => {
    expect(markdownTrigger('- ')).toEqual({ type: 'bullet' });
    expect(markdownTrigger('* ')).toEqual({ type: 'bullet' });
    expect(markdownTrigger('1. ')).toEqual({ type: 'numbered' });
    expect(markdownTrigger('[] ')).toEqual({ type: 'todo', attrs: { checked: false } });
    expect(markdownTrigger('[ ] ')).toEqual({ type: 'todo', attrs: { checked: false } });
    expect(markdownTrigger('> ')).toEqual({ type: 'quote' });
    expect(markdownTrigger('```')).toEqual({ type: 'code' });
    expect(markdownTrigger('---')).toEqual({ type: 'divider' });
  });

  it('returns null when no trigger matches', () => {
    expect(markdownTrigger('hello')).toBeNull();
    expect(markdownTrigger('#nospace')).toBeNull();
  });

  it('includes a queryEmbed block type labelled Query', () => {
    const entry = BLOCK_TYPES.find((b) => b.type === 'queryEmbed');
    expect(entry).toBeDefined();
    expect(entry?.label).toBe('Query');
  });
});
