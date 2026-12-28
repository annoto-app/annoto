import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { COLLAPSE_MS } from '../components/ui/Collapse';
import { DIALOG_EXIT_MS, SHEET_EXIT_MS } from '../components/ui/Dialog';

const here = dirname(new URL(import.meta.url).pathname);
const motion = readFileSync(resolve(here, 'annoto/tokens/motion.css'), 'utf8');
const app = readFileSync(resolve(here, 'app.css'), 'utf8');

/** Body of the first rule whose selector list contains `selector`. */
function ruleBody(css: string, selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
}

describe('motion tokens under reduced motion', () => {
  const reduced = motion.slice(motion.indexOf('@media (prefers-reduced-motion: reduce)'));

  it('keeps durations: fades still play instead of snapping', () => {
    expect(reduced).not.toMatch(/--dur-[\w-]+:\s*0m?s/);
  });

  it('removes movement: entrances stop scaling or sliding', () => {
    expect(reduced).toMatch(/--enter-scale:\s*1;/);
    expect(reduced).toMatch(/--enter-y:\s*0px;/);
  });

  it('lets only colour and opacity transitions run', () => {
    expect(reduced).toMatch(/transition-property:\s*opacity,/);
    expect(reduced).not.toMatch(/transition-property:[^;]*\btransform\b/);
  });

  it('defines the entrance amounts outside the media query', () => {
    const base = motion.slice(0, motion.indexOf('@media'));
    expect(base).toMatch(/--enter-scale:\s*0?\.97;/);
    expect(base).toMatch(/--enter-y:\s*4px;/);
  });
});

describe('the four motions', () => {
  const base = motion.slice(0, motion.indexOf('@media'));
  const ms = (name: string) => Number(base.match(new RegExp(`--dur-${name}:\\s*(\\d+)ms`))?.[1]);

  it('are a duration and a curve each, and leaving is shorter than arriving', () => {
    const step = (name: string) => base.match(new RegExp(`--motion-${name}:\\s*var\\(--dur-(\\w+)\\) var\\(--ease-[\\w-]+\\);`))?.[1] ?? '';
    for (const name of ['enter', 'exit', 'move', 'settle']) expect(ms(step(name)), name).toBeGreaterThan(0);
    expect(ms(step('exit'))).toBeLessThan(ms(step('enter')));
  });

  it('springs settle on the mark, and pass it by less than 3%', () => {
    const stops = base.match(/--ease-spring:\s*linear\(([^)]+)\)/)![1].split(',').map((s) => parseFloat(s));
    expect(stops.at(0)).toBe(0);
    expect(stops.at(-1)).toBe(1);
    expect(Math.max(...stops)).toBeGreaterThan(1);
    expect(Math.max(...stops)).toBeLessThan(1.03);
  });

  it('the waits written in code match the duration they wait for', () => {
    expect(COLLAPSE_MS).toBe(ms('fast'));
    expect(DIALOG_EXIT_MS).toBe(ms('fast'));
    expect(SHEET_EXIT_MS).toBe(ms('base'));
  });

  it('a press gives nothing under Reduce Motion', () => {
    expect(motion.slice(motion.indexOf('@media'))).toMatch(/--press-scale:\s*1;/);
  });
});

describe('keyboard-opened surfaces do not animate', () => {
  it('the ⌘K palette card opens without an entrance animation', () => {
    expect(ruleBody(app, '.app-palette__card')).not.toMatch(/animation/);
    expect(app).not.toMatch(/@keyframes palette-in\b/);
  });
});

describe('menus and popovers: one placement, an entrance only for the pointer', () => {
  const blocks = readFileSync(resolve(here, 'blocks.css'), 'utf8');
  const home = readFileSync(resolve(here, 'home.css'), 'utf8');
  const more = readFileSync(resolve(here, '../components/ui/MoreMenu.tsx'), 'utf8');
  const suggestion = readFileSync(resolve(here, '../components/doc-editor/suggestionMenu.ts'), 'utf8');
  const spacing = readFileSync(resolve(here, 'annoto/tokens/spacing.css'), 'utf8');
  const all = [app, blocks, home, more].join('\n');

  it('sets every menu apart from its trigger by --popover-offset, never a loose number', () => {
    expect(all).not.toMatch(/calc\(100% \+ (\d+px|var\(--space-\d\))\)/);
    // Menus placed by script use the same gap.
    const gap = spacing.match(/--popover-offset:\s*(\d+)px/)?.[1];
    expect(suggestion).toMatch(new RegExp(`POPOVER_OFFSET_PX = ${gap};`));
  });

  it('gives menus one minimum width, from the token', () => {
    const widths = [...all.matchAll(/(\.[\w-]*(?:menu|pop|suggest)[\w-]*)[^{]*\{[^}]*min-width:\s*([^;]+);/g)].map((m) => m[2].trim());
    expect(widths.length).toBeGreaterThan(0);
    expect(widths.filter((w) => w !== 'var(--popover-min-width)' && w !== '0')).toEqual([]); // 0: a flex child that may shrink
  });

  it('enters only when the pointer opened it, from its corner, and never on hover or typing', () => {
    const entrance = app.slice(app.indexOf('@starting-style {\n  :root:not([data-input="keyboard"])'));
    expect(entrance).toMatch(/opacity: 0; scale: var\(--enter-scale\)/);
    const listed = entrance.slice(entrance.indexOf(':is('), entrance.indexOf(')', entrance.indexOf(':is(')));
    for (const typed of ['.slash-menu', '.wikilink-suggest', '.object-picker-results', '.doc-slash-menu--sub']) expect(listed).not.toContain(typed);
    expect(app).toMatch(/\.home-menu, \.an-more__pop, \.qb-pop--end \{ transform-origin: top right; \}/);
    expect(blocks).not.toMatch(/\.doc-slash-menu--sub[^{]*\{[^}]*animation/);
    expect(blocks).not.toMatch(/\.block-menu \{[^}]*animation/);
  });
});
