// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { findInPage } from './findInPage';

afterEach(() => { document.body.innerHTML = ''; Reflect.deleteProperty(Element.prototype, 'checkVisibility'); });

function page(html: string) {
  document.body.innerHTML = `<div class="app-doc">${html}</div>`;
  return { root: document.querySelector('.app-doc')!, note: document.querySelector('.doc-editor')! };
}
const texts = (ranges: Range[]) => ranges.map(String);

describe('findInPage', () => {
  it('finds the words around the note, ignoring case, and leaves the note itself to the editor', () => {
    const { root, note } = page('<h1>Harbor sync</h1><div class="doc-editor"><p>harbor</p></div><aside><p>The HARBOR opens. A harbor.</p></aside>');
    const found = findInPage(root, note, 'harbor');
    expect(texts(found.before)).toEqual(['Harbor']);
    expect(texts(found.after)).toEqual(['HARBOR', 'harbor']);
  });

  it('finds words said across two lines of one turn, never across two turns', () => {
    const { root, note } = page('<div class="doc-editor"></div><ol><li><p><span>We open the</span><span> marina gate.</span></p></li><li><p>Late.</p></li></ol>');
    expect(texts(findInPage(root, note, 'the marina').after)).toEqual(['the marina']);
    expect(findInPage(root, note, 'gate.late').after).toEqual([]);
  });

  it('reads what lies in an element without a box of its own (the properties), not what is hidden', () => {
    // As browsers have it, which jsdom has not: an element with no box is not visible, `display: contents` too.
    Element.prototype.checkVisibility = function () { return !['none', 'contents'].includes(getComputedStyle(this).display); };
    const { root, note } = page('<div style="display: contents"><p>marina</p></div><div style="display: none"><p>marina</p></div><div class="doc-editor"></div>');
    expect(findInPage(root, note, 'marina').before).toHaveLength(1);
  });

  it('skips what is folding away, and finds nothing for an empty query', () => {
    const { root, note } = page('<div class="doc-editor"></div><div inert><p>marina</p></div><p>marina</p>');
    expect(findInPage(root, note, 'marina').after).toHaveLength(1);
    expect(findInPage(root, note, '')).toEqual({ before: [], after: [] });
  });
});
