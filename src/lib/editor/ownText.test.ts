import { expect, it } from 'vitest';
import type { ProseMirrorJSON, TemplateSet } from '../../types/domain';
import { ownText } from './ownText';

const p = (t: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const h = (t: string): ProseMirrorJSON => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] });
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });

it('leaves out headings and what the templates put there, and keeps what was written on a template line', () => {
  const templates = { templates: [{ id: 't', name: 'Call', doc: doc(h('Agenda'), p('What do we want from this call?'), p('Outcome:')) }], defaultId: 't' } as unknown as TemplateSet;
  const note = doc(h('Agenda'), p('What do we want from this call?'), p('Lisbon in May.'), p('Outcome: we go'), p('Outcome:'));
  expect(ownText(note, templates)).toBe('Lisbon in May.\nwe go');
  expect(ownText(note)).toBe('What do we want from this call?\nLisbon in May.\nOutcome: we go\nOutcome:');
});

it('knows Annoto’s own daily note without being told', () => {
  expect(ownText(doc(h('Focus'), p('The three things that make today a win.'), p('Called the bank.'), p('Win: the contract')))).toBe('Called the bank.\nthe contract');
});
