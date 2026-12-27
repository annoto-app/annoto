import { describe, expect, it } from 'vitest';
import type { TemplateSet } from '../../types/domain';
import { addHabit, patchTemplate, putTemplateBack, removeHabit, removeTemplate, toggleHabit } from './templateSet';

const doc = { type: 'doc' };
const set: TemplateSet = {
  defaultId: 'a',
  habits: [{ id: 'h', name: 'Journaling' }],
  templates: [
    { id: 'a', name: 'A', doc, title: '{{date}}', habitIds: ['h'] },
    { id: 'b', name: 'B', doc, habitIds: ['h'] },
  ],
};

describe('patchTemplate', () => {
  it('changes one template and drops what is set to undefined', () => {
    const next = patchTemplate(set, 'a', { name: 'New', title: undefined });
    expect(next.templates[0]).toEqual({ id: 'a', name: 'New', doc, habitIds: ['h'] });
    expect(next.templates[1]).toBe(set.templates[1]);
  });
  it('leaves the set alone when the template is gone (a late save of its text)', () => {
    expect(patchTemplate(set, 'gone', { name: 'x' })).toEqual(set);
  });
});

describe('removing a template', () => {
  it('hands the default to the first one left, and to none when it was the last', () => {
    const one = removeTemplate(set, 'a');
    expect(one.defaultId).toBe('b');
    expect(removeTemplate(one, 'b')).toMatchObject({ templates: [], defaultId: null });
  });
  it('keeps the default when another template goes', () => {
    expect(removeTemplate(set, 'b').defaultId).toBe('a');
  });
  it('Undo puts it back in its place, as the default again', () => {
    expect(putTemplateBack(removeTemplate(set, 'a'), set, 'a')).toEqual(set);
    expect(putTemplateBack(set, set, 'a')).toBe(set);
  });
  it('Undo brings the habits too: a set without templates is not kept', () => {
    const one = removeTemplate(set, 'b');
    expect(putTemplateBack({ templates: [], defaultId: null }, one, 'a')).toEqual(one);
  });
});

describe('habits', () => {
  it('turns a habit off and on for one template only', () => {
    const off = toggleHabit(set, 'a', 'h');
    expect(off.templates.map((t) => t.habitIds)).toEqual([[], ['h']]);
    expect(toggleHabit(off, 'a', 'h')).toEqual(set);
  });
  it('adds one to the templates named', () => {
    const next = addHabit(set, { id: 'r', name: 'Read' }, ['b']);
    expect(next.habits?.map((h) => h.id)).toEqual(['h', 'r']);
    expect(next.templates.map((t) => t.habitIds)).toEqual([['h'], ['h', 'r']]);
  });
  it('takes one off every template, and Undo is adding it back at its place', () => {
    const gone = removeHabit(set, 'h');
    expect(gone.habits).toEqual([]);
    expect(gone.templates.map((t) => t.habitIds)).toEqual([[], []]);
    expect(addHabit(gone, set.habits![0], ['a', 'b'], 0)).toEqual(set);
  });
});
