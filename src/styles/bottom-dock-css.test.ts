import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const here = dirname(new URL(import.meta.url).pathname);
const css = readdirSync(here).filter((f) => f.endsWith('.css')).map((f) => readFileSync(resolve(here, f), 'utf8')).join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const app = readFileSync(resolve(here, '../App.tsx'), 'utf8');

/** The declarations of every rule whose selector is exactly `selector`. */
const rulesFor = (selector: string): string =>
  [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1].trim() === selector).map((m) => m[2]).join(';');

describe('bottom dock', () => {
  it('toasts and the reminders card share one column, so a toast never covers the card', () => {
    const dock = app.slice(app.indexOf('<div className="app-bottom-dock">'));
    expect(dock.slice(0, dock.indexOf('</div>'))).toMatch(/<Toaster \/>\s*<Reminders \/>/);
    expect(rulesFor('.app-bottom-dock')).toMatch(/position:\s*fixed/);
    for (const own of ['.an-toaster', '.reminders-intro']) expect(rulesFor(own)).not.toMatch(/position:\s*fixed/);
  });
});
