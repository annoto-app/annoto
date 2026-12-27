import { describe, expect, it } from 'vitest';
import type { ProseMirrorJSON } from '../../types/domain';
import { diffLines, docLines, type DocLine, wordDiff } from './versionDiff';

const text = (t: string): ProseMirrorJSON => ({ type: 'text', text: t });
const p = (t: string): ProseMirrorJSON => ({ type: 'paragraph', content: t ? [text(t)] : [] });
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });
const line = (t: string): DocLine => ({ kind: 'paragraph', text: t, depth: 0 });

describe('docLines', () => {
  it('reads headings, lists, to-dos, quotes, code, links and dates as lines, without empty paragraphs', () => {
    const lines = docLines(doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Launch')] },
      p(''),
      { type: 'bulletList', content: [
        { type: 'listItem', content: [p('Venue'), { type: 'bulletList', content: [{ type: 'listItem', content: [p('Harbor hall')] }] }] },
      ] },
      { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [p('Third')] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { state: 'done' }, content: [p('Book it')] }] },
      { type: 'blockquote', content: [p('Said Ines')] },
      { type: 'codeBlock', content: [text('a = 1\nb = 2')] },
      { type: 'paragraph', content: [text('See '), { type: 'wikilink', attrs: { label: 'Orion notes' } }, text(' by '), { type: 'dueDate', attrs: { date: '2026-12-09' } }] },
      { type: 'horizontalRule' },
      { type: 'image', attrs: { alt: 'Floor plan' } },
    ));
    expect(lines).toEqual([
      { kind: 'heading', text: 'Launch', depth: 0, level: 2 },
      { kind: 'bullet', text: 'Venue', depth: 0 },
      { kind: 'bullet', text: 'Harbor hall', depth: 1 },
      { kind: 'number', text: 'Third', depth: 0, level: 3 },
      { kind: 'task', text: 'Book it', depth: 0, done: true },
      { kind: 'quote', text: 'Said Ines', depth: 0 },
      { kind: 'code', text: 'a = 1', depth: 0 },
      { kind: 'code', text: 'b = 2', depth: 0 },
      { kind: 'paragraph', text: 'See Orion notes by Wed, Dec 9', depth: 0 },
      { kind: 'rule', text: '', depth: 0 },
      { kind: 'media', text: 'Floor plan', depth: 0 },
    ]);
  });

  it('keeps the words of a block a newer Annoto wrote', () => {
    const future = { type: 'futureChart', attrs: { series: [1, 2] }, content: [p('Q3 numbers'), p('Q4 numbers')] };
    expect(docLines(doc(future)).map((l) => l.text)).toEqual(['Q3 numbers', 'Q4 numbers']);
  });

  it('names the blocks that keep their words in settings: a decision, a tracker, a link preview, a checklist', () => {
    const lines = docLines(doc(
      { type: 'decision', attrs: { name: 'Which CMS?' } },
      { type: 'tracker', attrs: { name: 'Water', value: 3, goal: 8 } },
      { type: 'linkPreview', attrs: { url: 'https://example.com', title: 'Calm software' } },
      { type: 'checklist', attrs: { name: 'Packing' }, content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { state: 'open' }, content: [p('Charger')] }] }] },
    ));
    expect(lines.map((l) => [l.text, l.depth])).toEqual([
      ['Decision: Which CMS?', 0], ['Water: 3 / 8', 0], ['Calm software', 0], ['Packing', 0], ['Charger', 1],
    ]);
  });

  it('reads a table row as one line', () => {
    const cell = (t: string) => ({ type: 'tableCell', content: [p(t)] });
    const table = { type: 'table', content: [{ type: 'tableRow', content: [cell('Day'), cell('Talk')] }] };
    expect(docLines(doc(table)).map((l) => l.text)).toEqual(['Day | Talk']);
  });
});

describe('diffLines', () => {
  it('marks the lines kept, added and removed', () => {
    const rows = diffLines([line('Intro'), line('Old idea'), line('End')], [line('Intro'), line('End'), line('Next steps')]);
    expect(rows.map((r) => [r.op, r.line.text])).toEqual([
      ['same', 'Intro'], ['removed', 'Old idea'], ['same', 'End'], ['added', 'Next steps'],
    ]);
  });

  it('shows a line edited in place word by word', () => {
    const [row] = diffLines([line('Ship the beta on Friday')], [line('Ship the release on Monday')]);
    expect(row.op).toBe('changed');
    expect(row.op === 'changed' && row.parts).toEqual([
      { op: 'same', text: 'Ship the ' },
      { op: 'removed', text: 'beta' },
      { op: 'added', text: 'release' },
      { op: 'same', text: ' on ' },
      { op: 'removed', text: 'Friday' },
      { op: 'added', text: 'Monday' },
    ]);
  });

  it('shows a line rewritten from scratch as one removed and one added', () => {
    const rows = diffLines([line('Budget is fine')], [line('Call Priya tomorrow')]);
    expect(rows.map((r) => r.op)).toEqual(['removed', 'added']);
  });

  it('counts a to-do checked off as a change of that line', () => {
    const open: DocLine = { kind: 'task', text: 'Book venue', depth: 0, done: false };
    const rows = diffLines([open], [{ ...open, done: true }]);
    expect(rows.map((r) => r.op)).toEqual(['changed']);
  });

  it('shows neighbouring changes as one, and still spells both texts', () => {
    const before = 'The number went from 38% to 41% after we changed the welcome email.';
    const after = 'The number rose 3% after we changed the email.';
    const parts = wordDiff(before, after)!;
    expect(parts.map((p) => [p.op, p.text.trim()])).toEqual([
      ['same', 'The number'], ['removed', 'went from 38% to 41%'], ['added', 'rose 3%'], ['same', 'after we changed the'], ['removed', 'welcome'], ['same', 'email.'],
    ]);
    expect(parts.filter((p) => p.op !== 'added').map((p) => p.text).join('')).toBe(before);
    expect(parts.filter((p) => p.op !== 'removed').map((p) => p.text).join('')).toBe(after);
  });
});
