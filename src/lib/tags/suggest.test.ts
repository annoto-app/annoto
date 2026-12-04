import { describe, it, expect } from 'vitest';
import type { Tag } from '../../types/domain';
import { sameTagName, tagQuery, tagRows } from './suggest';

const tag = (id: string, name: string, createdAt = '2026-01-01T00:00:00Z'): Tag => ({ id, name, color: null, createdAt });
const TAGS = [
  tag('t1', 'design'),
  tag('t2', 'Deep work', '2026-03-01T00:00:00Z'),
  tag('t3', 'web-design'),
  tag('t4', 'reading'),
  tag('t5', 'Café', '2026-02-01T00:00:00Z'),
  tag('t6', 'dev', '2026-04-01T00:00:00Z'),
];
// Object → tag names, as the store keeps it.
const MEMBERSHIP = new Map([
  ['o1', ['design', 'reading']],
  ['o2', ['design', 'web-design']],
  ['o3', ['design', 'Deep work']],
  ['o4', ['web-design']],
]);
const names = (rows: ReturnType<typeof tagRows>) => rows.map((r) => (r.kind === 'tag' ? r.tag.name : `+${r.name}`));

describe('tagRows', () => {
  it('lists every tag most used first, then most recent, when nothing is typed', () => {
    expect(names(tagRows(TAGS, MEMBERSHIP, ''))).toEqual(['design', 'web-design', 'Deep work', 'reading', 'dev', 'Café']);
  });

  it('filters as you type, case-insensitively, names that start with the text first', () => {
    expect(names(tagRows(TAGS, MEMBERSHIP, 'de'))).toEqual(['design', 'Deep work', 'dev', 'web-design', '+de']);
  });

  it('reads a leading # as part of the trigger, not the name', () => {
    expect(names(tagRows(TAGS, MEMBERSHIP, '#read'))).toEqual(['reading', '+read']);
  });

  it('matches unicode names whatever their case', () => {
    expect(names(tagRows(TAGS, MEMBERSHIP, 'CAFÉ'))).toEqual(['Café']);
  });

  it('offers no create row when a tag already has that name', () => {
    expect(names(tagRows(TAGS, MEMBERSHIP, 'Design'))).toEqual(['design', 'web-design']);
  });

  it('leaves out the tags the object already has, and offers none of them as new', () => {
    expect(names(tagRows(TAGS, MEMBERSHIP, 'design', new Set(['t1'])))).toEqual(['web-design']);
  });

  it('ends with Create tag when nothing matches', () => {
    expect(tagRows(TAGS, MEMBERSHIP, '  Q4 launch ')).toEqual([{ kind: 'create', name: 'Q4 launch' }]);
  });

  it('caps the list so a large workspace keeps a short menu', () => {
    const many = Array.from({ length: 30 }, (_, i) => tag(`m${i}`, `tag ${i}`));
    expect(tagRows(many, new Map(), 'tag').filter((r) => r.kind === 'tag')).toHaveLength(8);
  });
});

describe('tag names', () => {
  it('compares names the way people read them', () => {
    expect(sameTagName('Design', ' design ')).toBe(true);
    expect(sameTagName('ÄRGER', 'ärger')).toBe(true);
    expect(sameTagName('design', 'designs')).toBe(false);
  });

  it('takes the # off a typed name', () => {
    expect(tagQuery('  #Deep work ')).toBe('Deep work');
  });
});
