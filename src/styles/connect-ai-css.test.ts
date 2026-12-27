import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const here = dirname(new URL(import.meta.url).pathname);
const css = readdirSync(here).filter((f) => f.endsWith('.css')).map((f) => readFileSync(resolve(here, f), 'utf8')).join('\n');
const panel = ['home/ConnectAiPanel.tsx', 'settings/accounts/CommandForm.tsx', 'settings/accounts/AccountRow.tsx', 'settings/accounts/AccountsSection.tsx', 'settings/accounts/AddAccount.tsx']
  .map((f) => readFileSync(resolve(here, '../components', f), 'utf8')).join('\n');

describe('AI settings styles', () => {
  it('every connect-ai and acc class the panels use has a rule', () => {
    // Class names only (ids like "connect-ai-title" are not styled).
    const classAttrs = [...panel.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].map((m) => m[1] ?? m[2]);
    const used = [...new Set(classAttrs.flatMap((a) => a.split(/\s+/)).filter((c) => /^(connect-ai|acc)-/.test(c)))];
    expect(used.length).toBeGreaterThan(5);
    const missing = used.filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    expect(missing).toEqual([]);
  });
});
