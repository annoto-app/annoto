import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const here = dirname(new URL(import.meta.url).pathname);
const css = readdirSync(here).filter((f) => f.endsWith('.css')).map((f) => readFileSync(resolve(here, f), 'utf8')).join('\n');
const panel = readFileSync(resolve(here, '../components/home/ConnectAiPanel.tsx'), 'utf8');

describe('Connect AI panel styles', () => {
  it('every connect-ai class the panel uses has a rule', () => {
    // Class names only (ids like "connect-ai-title" are not styled).
    const classAttrs = [...panel.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].map((m) => m[1] ?? m[2]);
    const used = [...new Set(classAttrs.flatMap((a) => a.split(/\s+/)).filter((c) => c.startsWith('connect-ai')))];
    expect(used.length).toBeGreaterThan(10);
    const missing = used.filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    expect(missing).toEqual([]);
  });
});
