import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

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

describe('keyboard-opened surfaces do not animate', () => {
  it('the ⌘K palette card opens without an entrance animation', () => {
    expect(ruleBody(app, '.app-palette__card')).not.toMatch(/animation/);
    expect(app).not.toMatch(/@keyframes palette-in\b/);
  });
});
