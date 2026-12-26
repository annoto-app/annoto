import { describe, it, expect } from 'vitest';
import type { CollectionDef } from '../../lib/collections/types';
import type { ObjectType, Tag } from '../../types/domain';
import { listsFor, newOfType, pagesFor, sectionsFor } from './places';

const SATURDAY = '2026-12-26';
const pages = (q: string) => pagesFor(q, SATURDAY).map((p) => (p.meta ? `${p.label} · ${p.meta}` : p.label));
const sections = (q: string, build = { web: false, syncs: true }) => sectionsFor(q, build).map((p) => p.label);

describe('pagesFor', () => {
  it('finds a page by the start of its name, from the second letter', () => {
    expect(pages('cal')).toEqual(['Calendar']);
    expect(pages('Inbox')).toEqual(['Inbox']);
    expect(pages('to-do')).toEqual(['Tasks']);
    expect(pages('c')).toEqual([]);
    expect(pages('lendar')).toEqual([]);
    expect(pages('inbox ideas')).toEqual([]);
  });
  it('finds a day by its name or date', () => {
    expect(pages('today')).toEqual(['Daily note · Sat, Dec 26']);
    expect(pages('tomo')).toEqual(['Tomorrow · Sun, Dec 27']);
    expect(pages('yesterday')).toEqual(['Yesterday · Fri, Dec 25']);
    expect(pages('friday')).toEqual(['Friday · Fri, Jan 1']);
    expect(pages('dec 30')).toEqual(['Dec 30 · Wed, Dec 30']);
    expect(pagesFor('dec 30', SATURDAY)[0].target).toEqual({ kind: 'day', date: '2026-12-30' });
  });
  it('leaves a word that only starts like a day to the notes', () => {
    expect(pages('sun')).toEqual([]);
    expect(pages('mon')).toEqual([]);
  });
});

describe('sectionsFor', () => {
  it('finds a Settings section by its name or by what it holds', () => {
    expect(sections('dict')[0]).toBe('Settings › Dictation');
    expect(sections('microphone')).toEqual(['Settings › Meeting recording', 'Settings › Dictation']);
    expect(sections('settings key')).toEqual(['Settings › Keyboard']);
    expect(sections('recording')).toEqual(['Settings › Meeting recording']);
    expect(sections('settings')).toEqual([]); // the Settings page itself
  });
  it('offers only what the build has', () => {
    expect(sections('dictation', { web: true, syncs: true })).toEqual([]);
    expect(sections('sync', { web: false, syncs: false })).toEqual([]);
    expect(sections('sync')).toEqual(['Settings › Sync']);
  });
});

describe('listsFor', () => {
  const tags = [{ id: 't1', name: 'design', color: null }, { id: 't2', name: 'web/design', color: 'teal' }, { id: 't3', name: 'home', color: null }] as Tag[];
  const defs = [{ id: 'c1', name: 'Design library' }, { id: 'tasks', name: 'Tasks' }, { id: 'inbox', name: 'Inbox' }] as CollectionDef[];
  const lists = (q: string) => listsFor(q, tags, defs).map((p) => p.label);

  it('finds collections and tags by a word of their name, never the built-in ones', () => {
    expect(lists('des')).toEqual(['Design library', '#design', '#web/design']);
    expect(lists('lib')).toEqual(['Design library']);
    expect(lists('tasks')).toEqual([]);
    expect(lists('d')).toEqual([]);
  });
  it('# asks for tags alone, all of them with nothing after it', () => {
    expect(lists('#des')).toEqual(['#design', '#web/design']);
    expect(lists('#')).toEqual(['#design', '#web/design', '#home']);
  });
});

describe('newOfType', () => {
  const types = [{ id: 'b', name: 'Book' }, { id: 'bc', name: 'Book club' }, { id: 'p', name: 'Person' }] as ObjectType[];
  const parsed = (q: string) => { const r = newOfType(q, types); return r && [r.type.id, r.title]; };
  it('reads "new" and a type, with or without a title', () => {
    expect(parsed('new book')).toEqual(['b', '']);
    expect(parsed('New Book Dune')).toEqual(['b', 'Dune']);
    expect(parsed('new book club October')).toEqual(['bc', 'October']);
    expect(parsed('new per')).toEqual(['p', '']);
  });
  it('is not every search that starts with "new"', () => {
    expect(parsed('new')).toBeNull();
    expect(parsed('newbook')).toBeNull();
    expect(parsed('new office plan')).toBeNull();
  });
});
