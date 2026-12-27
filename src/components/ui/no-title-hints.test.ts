import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import ts from 'typescript';

const src = resolve(dirname(new URL(import.meta.url).pathname), '../..');
/** The launcher's window is only as tall as its bar: its tools keep the system tooltip, drawn outside the window. */
const ALLOWED = new Set(['launcher/parts.tsx']);
/** Components that pass `title` on to their element as the HTML attribute. */
const PASS_THROUGH = new Set(['Button', 'Badge']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

/** `file:line` of every `title=` on an HTML element (or a component that hands it on to one). */
function titleHints(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  // Parsing every component takes seconds on a busy computer: only a file with the word can have the attribute.
  if (!/\btitle\s*=/.test(text)) return [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText(sf);
      const dom = /^[a-z]/.test(tag) || PASS_THROUGH.has(tag);
      for (const a of n.attributes.properties) {
        if (dom && ts.isJsxAttribute(a) && a.name.getText(sf) === 'title') {
          found.push(`${relative(src, file)}:${sf.getLineAndCharacterOfPosition(a.getStart()).line + 1}`);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe('hints', () => {
  // WebKit shows a title late and plain, never on keyboard focus and never with a shortcut: hints are data-tooltip.
  it('no element carries a title attribute as its hint', () => {
    const offenders = files(src).filter((f) => !ALLOWED.has(relative(src, f))).flatMap(titleHints);
    expect(offenders).toEqual([]);
  });
});
