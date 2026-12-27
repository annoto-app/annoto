// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isTyping } from './isTyping';

const el = (html: string) => { const box = document.createElement('div'); box.innerHTML = html; return box.firstElementChild; };

describe('isTyping', () => {
  it('is where a key writes or picks: fields, lists, radios and the editor', () => {
    for (const html of ['<input>', '<input type="date">', '<input type="radio">', '<textarea></textarea>', '<select></select>', '<p contenteditable></p>']) {
      expect(isTyping(el(html)), html).toBe(true);
    }
  });

  it('is not a to-do’s box, a button or the page', () => {
    for (const target of [el('<input type="checkbox">'), el('<button></button>'), document.body, window, null]) expect(isTyping(target)).toBe(false);
  });
});
