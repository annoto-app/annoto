import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const cssPath = resolve(dirname(new URL(import.meta.url).pathname), 'app.css');
const css = readFileSync(cssPath, 'utf8') + readFileSync(resolve(dirname(cssPath), 'blocks.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'home.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'connect-ai.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'calendars.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'recording.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'history.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'review.css'), 'utf8') + readFileSync(resolve(dirname(cssPath), 'plan.css'), 'utf8');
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

// Every stylesheet the app ships, plus the CSS the ui/ primitives inject when they load.
const stylesDir = dirname(cssPath);
const srcDir = resolve(stylesDir, '..');
const sheet = (p: string) => readFileSync(p, 'utf8');
const injected = (p: string) => [...sheet(p).matchAll(/textContent = `([\s\S]*?)`/g)].map((m) => m[1]).join('\n');
const everyCss = [
  ...readdirSync(stylesDir).filter((f) => f.endsWith('.css')).map((f) => sheet(resolve(stylesDir, f))),
  sheet(resolve(srcDir, 'launcher/launcher.css')),
  ...readdirSync(resolve(srcDir, 'components/sync')).filter((f) => f.endsWith('.css')).map((f) => sheet(resolve(srcDir, 'components/sync', f))),
  ...readdirSync(resolve(srcDir, 'components/ui')).filter((f) => /^[A-Z]\w+\.tsx$/.test(f)).map((f) => injected(resolve(srcDir, 'components/ui', f))),
].join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const declarations = (prop: RegExp) => [...everyCss.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)/g)].filter((m) => prop.test(m[1])).map((m) => `${m[1]}: ${m[2].trim()}`);

describe('every stylesheet stays on the design scale', () => {
  it('sizes text with the type scale (em stays allowed for text inside text)', () => {
    expect(declarations(/^font-size$/).filter((d) => /\d(px|rem)\b/.test(d))).toEqual([]);
  });
  it('weights text with the weight tokens', () => {
    expect(declarations(/^font-weight$/).filter((d) => /\d/.test(d))).toEqual([]);
  });
  it('times transitions with the --dur-* scale (delays may be any value)', () => {
    // Keyframe animations keep their own choreography (onboarding, loops); a transition is a response to the person.
    const raw = declarations(/^transition(-duration)?$/).filter((d) => /(^|[\s,(:])\d*\.?\d+m?s\b/.test(d.replace(/\)\s+\d*\.?\d+m?s(\s*[,;]|\s*$)/g, ')')));
    expect(raw).toEqual([]);
  });
  it('eases with the curve tokens, never an inline cubic-bezier or a bare ease keyword', () => {
    const raw = declarations(/^(transition|animation)(-timing-function)?$/).filter((d) => /cubic-bezier\(|\b(ease|ease-in|ease-out|ease-in-out)\b/.test(d.replace(/var\(--[\w-]+\)/g, '')));
    expect(raw).toEqual([]);
  });
  it('draws every keyboard focus ring with --focus-ring', () => {
    expect(declarations(/^outline$/).filter((d) => d.includes('--border-focus') || /^outline: \d+px solid var\(--accent\)/.test(d))).toEqual([]);
  });
});
