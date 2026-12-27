import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const here = dirname(new URL(import.meta.url).pathname);
const src = resolve(here, '..');
const read = (path: string) => readFileSync(path, 'utf8');
const rules = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
  selectors: selectors.trim().split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, ' ')),
  body,
}));
const radiusOf = (body: string) => /(?:^|[;\s])border(?:-[a-z]+)*-radius:\s*([^;]+)/.exec(body)?.[1].trim() ?? '';

// Every stylesheet, and the CSS the ui/ primitives inject.
const everyRule = readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).flatMap((f) => {
  if (f.endsWith('.css')) return rules(read(resolve(src, f)));
  if (!/^components\/ui\/[A-Z]\w+\.tsx$/.test(f)) return [];
  return [...read(resolve(src, f)).matchAll(/textContent = `([\s\S]*?)`/g)].flatMap((m) => rules(m[1]));
});
const corners = read(resolve(here, 'corners.css'));
const listed = (shape: string) => new Set(rules(corners.slice(corners.indexOf('::after {'))).filter((r) => r.body.includes(`corner-shape: ${shape}`)).flatMap((r) => r.selectors));
const wearing = (radius: RegExp) => [...new Set(everyRule.filter((r) => radius.test(radiusOf(r.body))).flatMap((r) => r.selectors))];

describe('squircle corners', () => {
  it('leave pills and circles round: each one is in the list of corners.css', () => {
    const round = listed('round');
    expect(wearing(/--radius-(pill|round)|50%/).filter((s) => !round.has(s))).toEqual([]);
  });

  it('go along with a radius taken from the parent', () => {
    const inherited = listed('inherit');
    expect(wearing(/^inherit$/).filter((s) => !inherited.has(s))).toEqual([]);
  });

  it('list nothing that no longer wears such a radius', () => {
    const known = new Set([...wearing(/--radius-(pill|round)|50%/), ...wearing(/^inherit$/)]);
    expect([...listed('round'), ...listed('inherit')].filter((s) => !known.has(s))).toEqual([]);
  });

  it('look as round as the corners they replace, so every radius of the scale grows alike', () => {
    const scale = (css: string) => new Map([...css.matchAll(/--radius-(\w+):\s*(\d+)px/g)].map((m) => [m[1], Number(m[2])]));
    const plain = scale(read(resolve(here, 'annoto/tokens/spacing.css')));
    plain.delete('pill');
    const squircles = scale(corners);
    for (const [step, px] of plain) expect(Math.abs((squircles.get(step) ?? 0) - px * 1.84), step).toBeLessThan(1);
  });
});
