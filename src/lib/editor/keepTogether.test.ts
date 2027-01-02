// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from './extensions';
import { findPhones, findUnits } from './keepTogether';
import { stubPhone } from '../../hooks/testPhone';

const units = (text: string) => findUnits(text).map(([from, to]) => text.slice(from, to));
const phones = (text: string) => findPhones(text).map(([from, to]) => text.slice(from, to));
const editorWith = (text: string) => new Editor({ extensions: richDocExtensions('Type'), content: `<p>${text}</p>` });
const kept = (editor: Editor) => [...editor.view.dom.querySelectorAll('.keep-together')].map((el) => el.textContent);

describe('number and unit', () => {
  it.each([
    ['The tram costs 14 € a day.', ['14 €']],
    ['Between 9–12 °C, 40 km away', ['9–12 °C', '40 km']],
    ['About 1,215.95 EUR, or $ 20', ['1,215.95 EUR', '$ 20']],
    ['12 000 € in all', ['12 000 €']],
    ['Leaves at 9 am, 5 min walk', ['9 am', '5 min']],
    ['20 % off', ['20 %']],
  ])('%s', (text, expected) => expect(units(text)).toEqual(expected));

  it('leaves alone what is no amount', () => {
    for (const text of ['14€', 'Room 5 has a view', '3 minutes', 'A4 m', '5 March', 'kg 5x']) expect(units(text), text).toEqual([]);
  });
});

describe('phone numbers', () => {
  it('finds the ones with a country code', () => {
    expect(phones('Call +39 0461 000 000 or +1 (555) 010-0199.')).toEqual(['+39 0461 000 000', '+1 (555) 010-0199']);
  });

  it('leaves sums, short numbers and years alone', () => {
    for (const text of ['+5 points', '1 + 2000 + 30', '0461 000 000', '+12 34', 'a+390461000000', '+1 234 567 890 123 456 789']) expect(phones(text), text).toEqual([]);
  });
});

describe('in a note', () => {
  it('keeps them on one line, and follows the typing', () => {
    const editor = editorWith('Ticket 14 € each');
    expect(kept(editor)).toEqual(['14 €']);
    editor.commands.insertContentAt(8, '2');
    expect(kept(editor)).toEqual(['214 €']);
    editor.commands.deleteRange({ from: 11, to: 13 });
    expect(kept(editor)).toEqual([]);
    expect(editor.getText()).toBe('Ticket 214 each');
  });

  it('does not touch the line before or after the one being written', () => {
    const editor = new Editor({ extensions: richDocExtensions('Type'), content: '<p>5 km</p><p>walk</p><p>7 km</p>' });
    editor.commands.insertContentAt(11, ' 2 h');
    expect(kept(editor)).toEqual(['5 km', '2 h', '7 km']);
  });

  it('stays out of code blocks', () => {
    const editor = new Editor({ extensions: richDocExtensions('Type'), content: '<pre><code>size 14 €</code></pre>' });
    expect(kept(editor)).toEqual([]);
  });

  it('a phone number is a call link on a phone only, and the note itself does not change', () => {
    expect(editorWith('Call +39 0461 000 000').view.dom.querySelector('a')).toBeNull();
    stubPhone(true);
    const editor = editorWith('Call +39 0461 000 000');
    expect(editor.view.dom.querySelector('a')!.getAttribute('href')).toBe('tel:+390461000000');
    expect(JSON.stringify(editor.getJSON())).not.toContain('tel:');
  });

  it('a number that is already a link keeps its link', () => {
    stubPhone(true);
    const editor = editorWith('<a href="https://example.com">+39 0461 000 000</a>');
    expect([...editor.view.dom.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['https://example.com']);
  });
});
