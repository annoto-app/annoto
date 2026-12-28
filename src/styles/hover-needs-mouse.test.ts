import postcss from 'postcss';
import { describe, expect, test } from 'vitest';
import { hoverNeedsMouse } from '../../vite.hover';

const tight = (css: string): string => css.replace(/\s/g, '');
const built = (css: string): string => tight(postcss([hoverNeedsMouse()]).process(css, { from: undefined }).css);

describe('hover needs a mouse', () => {
  test('a look for a resting mouse is kept to the devices with one', () => {
    expect(built('.a:hover { color: red; }')).toBe(tight('@media (any-hover: hover) { .a:hover { color: red; } }'));
  });

  test('the other ways into the same look stay for everyone, in the same place', () => {
    expect(built('.a:hover, .a[aria-selected="true"] { color: red; } .b { color: blue; }'))
      .toBe(tight('.a[aria-selected="true"] { color: red; } @media (any-hover: hover) { .a:hover { color: red; } } .b { color: blue; }'));
  });

  test.each([
    ['what comes up under the mouse, which a tap brings up too', '.row:hover .more { opacity: 1; }'],
    ['a look shared with the focus', '.row:is(:hover, :focus-within) { color: red; }'],
    ['the absence of a mouse', '.row:not(:hover) { color: red; }'],
    ['a rule that asks already', '@media (hover: hover) { .a:hover { color: red; } }'],
  ])('leaves alone %s', (_, css) => {
    expect(built(css)).toBe(tight(css));
  });
});
