import { describe, it, expect } from 'vitest';
import { tabLabel, type TabLabelLookups } from './tabLabel';
import { shortDate } from '../date/day';
import type { AnnotoObject, ObjectType, Tag } from '../../types/domain';
import type { CollectionDef } from '../collections/types';

const lookups: TabLabelLookups = {
  objects: [{ id: 'o1', title: 'Roadmap' } as AnnotoObject, { id: 'o2', title: '' } as AnnotoObject],
  objectTypes: [{ id: 'book', name: 'Book' }] as ObjectType[],
  tags: [{ id: 'g1', name: 'Reading' } as Tag],
  collectionDefs: [{ id: 'c1', name: 'Faves' } as CollectionDef],
};

describe('tabLabel', () => {
  it('names a type page after its objects', () => {
    expect(tabLabel({ kind: 'type', typeId: 'book' }, lookups)).toBe('Books');
  });
  it('labels static views', () => {
    expect(tabLabel({ kind: 'home' }, lookups)).toBe('Home');
    expect(tabLabel({ kind: 'tasks' }, lookups)).toBe('Tasks');
    expect(tabLabel({ kind: 'inbox' }, lookups)).toBe('Inbox');
    expect(tabLabel({ kind: 'calendar' }, lookups)).toBe('Calendar');
  });
  it('labels a Weekly review by its week number', () => {
    expect(tabLabel({ kind: 'week', start: '2026-11-30' }, lookups)).toBe('Week 49');
  });
  it('labels a day by its readable date, not the raw ISO key', () => {
    expect(tabLabel({ kind: 'day', date: '2026-06-17' }, lookups)).toBe(shortDate('2026-06-17'));
  });
  it('resolves object/tag/collection names from lookups', () => {
    expect(tabLabel({ kind: 'object', objectId: 'o1' }, lookups)).toBe('Roadmap');
    expect(tabLabel({ kind: 'tag', tagId: 'g1' }, lookups)).toBe('Reading');
    expect(tabLabel({ kind: 'collection', collectionId: 'c1' }, lookups)).toBe('Faves');
  });
  it('falls back when unresolved or empty', () => {
    expect(tabLabel({ kind: 'object', objectId: 'o2' }, lookups)).toBe('Untitled'); // empty title
    expect(tabLabel({ kind: 'object', objectId: 'x' }, lookups)).toBe('Untitled');
    expect(tabLabel({ kind: 'tag', tagId: 'x' }, lookups)).toBe('Tag');
    expect(tabLabel({ kind: 'collection', collectionId: 'x' }, lookups)).toBe('Collection');
  });
});
