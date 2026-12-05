import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const cssPath = resolve(dirname(new URL(import.meta.url).pathname), 'app.css');
const css = readFileSync(cssPath, 'utf8') + readFileSync(resolve(dirname(cssPath), 'blocks.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'home.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'connect-ai.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'calendars.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'recording.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'history.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'review.css'), 'utf8');
const tokensDir = resolve(dirname(cssPath), 'annoto/tokens');
const tokenCss = readdirSync(tokensDir).map((f) => readFileSync(resolve(tokensDir, f), 'utf8')).join('\n');

describe('app.css is fully tokenized', () => {
  it('contains no hardcoded oklch() color literals', () => {
    expect(css).not.toMatch(/oklch\(/);
  });
  it('contains no legacy --color-* shim references', () => {
    expect(css).not.toMatch(/var\(--color-/);
  });
  it('stacks floating UI on the --z-* scale, not on loose numbers', () => {
    // Single digits are local stacking inside one component; anything that floats over the app uses the scale.
    const loose = [...css.matchAll(/z-index:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((v) => !/^(\d|var\(--z-|calc\(var\(--z-)/.test(v));
    expect(loose).toEqual([]);
  });
  it('references only custom properties that are defined somewhere', () => {
    // An undefined var() silently drops the whole declaration (e.g. `font:`),
    // so the element falls back to inherited styles — a classic theme glitch.
    const defined = new Set([...(tokenCss + css).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = new Set([...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]));
    const missing = [...used].filter((v) => !v.startsWith('--_') && !defined.has(v));
    expect(missing).toEqual([]);
  });
});
