// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import type { ProseMirrorJSON } from '../../types/domain';
import { richDocExtensions } from './extensions';
import { fromEditorDoc, toEditorDoc } from './unknownContent';
import { templateSlashItems } from './slashItems';

const text = (t: string, marks?: ProseMirrorJSON['marks']): ProseMirrorJSON => ({ type: 'text', text: t, ...(marks && { marks }) });
/** A paragraph as the editor saves it. */
const p = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'paragraph', attrs: { variant: null }, content });
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });
/** A block no Annoto has: what a newer version could write. */
const chart: ProseMirrorJSON = {
  type: 'futureChart',
  attrs: { kind: 'bar', series: [{ label: 'Q1', value: 3 }], note: null },
  content: [p(text('Revenue by quarter'))],
};

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

/** Opens `stored` as the note editor does. */
function open(stored: ProseMirrorJSON): Editor {
  editor = new Editor({ extensions: richDocExtensions(''), content: toEditorDoc(stored) });
  return editor;
}
/** What the note editor saves. */
const saved = (e: Editor): ProseMirrorJSON => fromEditorDoc(e.getJSON() as ProseMirrorJSON);
const typeAtEnd = (e: Editor, words: string) => e.chain().focus('end').insertContent(words).run();

describe('content from a newer Annoto', () => {
  it('a block this version does not know shows a placeholder and survives an edit byte for byte', () => {
    const e = open(doc(p(text('Before')), chart, p(text('After'))));

    expect(e.view.dom.textContent).toContain('This block needs a newer Annoto');
    expect(e.view.dom.textContent).toContain('Revenue by quarter');
    typeAtEnd(e, ' and more');

    const out = saved(e);
    expect(JSON.stringify(out.content?.[1])).toBe(JSON.stringify(chart));
    expect(out.content?.[0]).toEqual(p(text('Before')));
    expect(out.content?.[2]).toEqual(p(text('After and more')));
  });

  it('an inline node it does not know stays where it was in the line', () => {
    const mention = { type: 'futureMention', attrs: { id: 'u1', label: 'Ines' } };
    const e = open(doc(p(text('Ask '), mention, text(' today'))));

    expect(e.view.dom.querySelector('[data-unknown-inline]')?.textContent).toBe('Needs a newer Annoto');
    typeAtEnd(e, '!');

    expect(saved(e)).toEqual(doc(p(text('Ask '), mention, text(' today!'))));
  });

  it('a mark it does not know stays on its text, with the marks it knows', () => {
    const comment = { type: 'futureComment', attrs: { thread: 't1' } };
    const e = open(doc(p(text('Plain '), text('discussed', [{ type: 'bold' }, comment]))));
    typeAtEnd(e, ' more');

    const [plain, marked, typed] = saved(e).content![0].content!;
    expect(plain).toEqual(text('Plain '));
    expect(marked.text).toBe('discussed');
    expect(marked.marks).toHaveLength(2);
    expect(marked.marks).toContainEqual(comment);
    expect(marked.marks).toContainEqual({ type: 'bold' });
    expect(typed).toEqual(text(' more', [{ type: 'bold' }])); // typed on: bold carries over, the unknown mark does not
  });

  it("an attribute it does not know stays on its node, and a split leaves it on the first half", () => {
    const item = (id: string, words: string, extra: Record<string, unknown> = {}) => ({
      type: 'taskItem',
      attrs: { checked: false, id, state: 'open', ...extra },
      content: [p(text(words))],
    });
    const e = open(doc({ type: 'taskList', content: [item('t1', 'Water plants', { repeat: 'weekly' })] }));

    expect(saved(e).content?.[0]).toEqual({ type: 'taskList', content: [item('t1', 'Water plants', { repeat: 'weekly' })] });
    const afterWords = 3 + 'Water plants'.length; // inside taskList > taskItem > paragraph
    e.chain().setTextSelection(afterWords).splitListItem('taskItem').run();

    const items = saved(e).content![0].content!;
    expect(items[0].attrs).toMatchObject({ id: 't1', repeat: 'weekly' });
    expect(items[1].attrs).not.toHaveProperty('repeat');
  });

  it('a known node where this version does not allow it keeps its whole top-level block aside', () => {
    const list = { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'heading', attrs: { level: 2 }, content: [text('Title')] }] }] };
    const e = open(doc(list, p(text('Next'))));
    typeAtEnd(e, ' line');

    const out = saved(e);
    expect(JSON.stringify(out.content?.[0])).toBe(JSON.stringify(list));
    expect(out.content?.[1]).toEqual(p(text('Next line')));
  });

  it("a stored node named like a placeholder is kept as it is, never taken for one", () => {
    const forged = { type: 'unknownBlock', attrs: { raw: p(text('hidden')) } };
    const e = open(doc(forged, p(text('x'))));
    typeAtEnd(e, 'y');

    expect(JSON.stringify(saved(e).content?.[0])).toBe(JSON.stringify(forged));
  });

  it('a type named like an object property is unknown too', () => {
    const odd = { type: 'constructor', content: [p(text('kept'))] };
    const e = open(doc(odd, p(text('x'))));
    typeAtEnd(e, 'y');

    expect(saved(e).content?.[0]).toEqual(odd);
  });

  it('a note it fully knows saves exactly as before, with no trace of the placeholders', () => {
    const known = doc(
      { type: 'heading', attrs: { level: 3 }, content: [text('Plan')] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('Item', [{ type: 'link', attrs: { href: 'https://example.com' } }]))] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(text('Cell'))] }] }] },
    );
    const first = saved(open(known));
    expect(editor?.view.dom.querySelector('h3')?.textContent).toBe('Plan'); // known attributes reach the node
    editor?.destroy();

    const second = saved(open(first));
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).not.toMatch(/unknown/);
    expect(second.content?.[1]).not.toHaveProperty('attrs');
  });

  it('a template from a newer Annoto, inserted from the / menu, keeps what this version does not know', () => {
    const misplaced = { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'heading', attrs: { level: 2 }, content: [text('Title')] }] }] };
    const todo = { type: 'taskItem', attrs: { checked: false, id: 'old', state: 'open', repeat: 'weekly' }, content: [p(text('Water plants'))] };
    const template = doc(
      p(text('Review of {{title}}')),
      chart,
      { type: 'taskList', content: [todo] },
      p(text('Ask '), { type: 'futureMention', attrs: { id: 'u1' } }),
      misplaced,
    );
    const e = open(doc(p(text('Notes'))));
    const [insert] = templateSlashItems([{ id: 't1', name: 'Review', doc: template }], () => ({ date: '2026-12-05', time: '09:00', title: 'Q4' }));

    insert.run(e);

    expect(e.view.dom.textContent).toContain('This block needs a newer Annoto');
    const out = saved(e).content!;
    expect(out.find((n) => n.type === 'paragraph' && n.content?.[0].text === 'Review of Q4')).toBeDefined();
    expect(out.map((n) => JSON.stringify(n))).toEqual(expect.arrayContaining([JSON.stringify(chart), JSON.stringify(misplaced)]));
    const items = out.find((n) => n.type === 'taskList')!.content!;
    expect(items[0].attrs).toMatchObject({ repeat: 'weekly' });
    expect(items[0].attrs?.id).not.toBe('old'); // a fresh copy, as for any template
    expect(out).toContainEqual(p(text('Ask '), { type: 'futureMention', attrs: { id: 'u1' } }));
  });

  it('a pasted placeholder brings its block back, and one with damaged data is not a placeholder', () => {
    const e = open(doc(p(text('x'))));
    const raw = JSON.stringify(chart).replace(/"/g, '&quot;');
    e.commands.setContent(`<div data-unknown-block data-raw="${raw}"></div><div data-unknown-block data-raw="{oops"></div>`);

    const out = saved(e);
    expect(out.content?.[0]).toEqual(chart);
    expect(JSON.stringify(out)).not.toContain('oops');
  });
});
