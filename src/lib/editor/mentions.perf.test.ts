// @vitest-environment node
// A wall-clock check, run alone by `npm run test:perf` (CI too): inside the parallel suite a busy computer, not the
// code, decides how long it takes.
import { expect, it } from 'vitest';
import type { ProseMirrorJSON } from '../../types/domain';
import { findMentions } from './mentions';

const para = (t: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });

it('reads the most notes Unlinked mentions opens (100) of 300 paragraphs each quickly', () => {
  const docs = Array.from({ length: 100 }, (_, n): ProseMirrorJSON => ({
    type: 'doc',
    content: Array.from({ length: 300 }, (_, i) => para(
      i % 7 ? `Line ${i} of note ${n}: the plugins catalogue, https://example.com/plugins/${i}, and more words around it.`
        : `Enabling Plugins for ${n}: the Plugins section, line ${i}.`,
    )),
  }));
  const started = performance.now();
  const found = docs.map((d) => findMentions(d, 'Plugins'));
  // ~60ms on a laptop; the limit leaves room for a slow CI runner.
  expect(performance.now() - started).toBeLessThan(1000);
  expect(found[0]).toHaveLength(43 * 2);
});
