// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import type { ProseMirrorJSON } from '../../types/domain';
import { richDocExtensions } from './extensions';
import { docSchema, fromEditorDoc, toEditorDoc } from './unknownContent';
import { UNKNOWN_BLOCK, UNKNOWN_INLINE, UNKNOWN_MARK } from './UnknownNodes';

// Cut, copy and paste inside Annoto go through the clipboard as HTML, so what a newer Annoto wrote must survive
// that trip: placeholders and every attribute this version does not define.

type Json = ProseMirrorJSON;
const text = (t: string, marks?: Json['marks']): Json => ({ type: 'text', text: t, ...(marks && { marks }) });
const PLACEHOLDERS = [UNKNOWN_BLOCK, UNKNOWN_INLINE, UNKNOWN_MARK];

/** `node` with an attribute no Annoto defines on it, every node inside it and every mark. */
function withFutureAttrs(node: Json): Json {
  if (node.type === 'text') return { ...node, ...(node.marks && { marks: node.marks.map((m) => ({ ...m, attrs: { ...m.attrs, future: `${m.type}-kept` } })) }) };
  return {
    ...node,
    attrs: { ...node.attrs, future: `${node.type}-kept` },
    ...(node.content && { content: node.content.map(withFutureAttrs) }),
  };
}

/** Attributes a real note has where an empty node of the type would not paste (a link without an address). */
const REAL_ATTRS: Record<string, Record<string, unknown>> = {
  link: { href: 'https://example.com' },
  wikilink: { targetId: 'o1', label: 'Plan' },
};
const cell = (type: string, words: string): Json => ({ type, content: [{ type: 'paragraph', content: [text(words)] }] });
/** An empty table has a row without cells, which no paste keeps: a real one has a header row and a body row. */
const TABLE: Json = {
  type: 'table',
  content: [
    { type: 'tableRow', content: [cell('tableHeader', 'Name'), cell('tableHeader', 'Role')] },
    { type: 'tableRow', content: [cell('tableCell', 'Ada'), cell('tableCell', 'Lead')] },
  ],
};

/** A note holding every kind of block, inline node and mark this version has, each with an attribute from a newer
 *  Annoto, plus a block, an inline node and a mark this version does not have at all. */
function noteFromTheFuture(): Json {
  const s = docSchema();
  const known = (name: string) => !PLACEHOLDERS.includes(name);
  const blocks = Object.values(s.nodes)
    .filter((t) => t.isInGroup('block') && known(t.name))
    .map((t) => (t.name === 'table' ? TABLE : (t.createAndFill()!.toJSON() as Json)));
  const inlines = Object.values(s.nodes)
    .filter((t) => t.isInline && t.isAtom && t.name !== 'text' && known(t.name))
    .map((t) => t.createAndFill(REAL_ATTRS[t.name])!.toJSON() as Json);
  const marked = Object.values(s.marks)
    .filter((m) => known(m.name))
    .map((m) => text(`${m.name} `, [m.create(REAL_ATTRS[m.name]).toJSON() as NonNullable<Json['marks']>[number]]));
  const line: Json = { type: 'paragraph', content: [text('Inline: '), ...inlines, ...marked] };
  return {
    type: 'doc',
    content: [
      ...[...blocks, line].map(withFutureAttrs),
      { type: 'futureChart', attrs: { kind: 'bar' }, content: [{ type: 'paragraph', content: [text('Revenue')] }] },
      {
        type: 'paragraph',
        content: [
          text('Ask '),
          { type: 'futureMention', attrs: { id: 'u1' } },
          text(' about it', [{ type: 'futureComment', attrs: { thread: 't1' } }]),
        ],
      },
    ],
  };
}

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
});

/** Opens `stored` as the note editor does. */
function open(stored: Json): Editor {
  const e = new Editor({ extensions: richDocExtensions(''), content: toEditorDoc(stored) });
  editors.push(e);
  e.view.dispatch(e.state.tr); // as the note editor does when it opens: to-dos get their id and state
  return e;
}
/** What the note editor saves. */
const saved = (e: Editor): Json => fromEditorDoc(e.getJSON() as Json);

/** A system clipboard: what a copy or cut puts there, a paste reads back. */
function clipboard() {
  const data = new Map<string, string>();
  return {
    files: [] as File[],
    types: [] as string[],
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    clearData: () => data.clear(),
  };
}
type Clipboard = ReturnType<typeof clipboard>;

/** Fires a clipboard event on the editor as the browser does on ⌘C, ⌘X or ⌘V. */
function fire(e: Editor, kind: 'copy' | 'cut' | 'paste', data: Clipboard): void {
  const event = new Event(kind, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: data });
  e.view.dom.dispatchEvent(event);
}

/** Every value of an attribute a newer Annoto wrote, wherever it sits in `json`. */
const futureValues = (json: Json): string[] => (JSON.stringify(json).match(/"future":"[^"]+"/g) ?? []).sort();

describe('clipboard with content from a newer Annoto', () => {
  it('copy and paste into another note keeps every unknown attribute and placeholder byte for byte', () => {
    const stored = noteFromTheFuture();
    const source = open(stored);
    const before = saved(source);
    expect(futureValues(before)).toEqual(futureValues(stored)); // nothing lost on the way in

    const data = clipboard();
    source.commands.selectAll();
    fire(source, 'copy', data);
    const target = open({ type: 'doc', content: [{ type: 'paragraph' }] });
    target.commands.selectAll();
    fire(target, 'paste', data);

    const pasted = saved(target);
    expect(futureValues(pasted)).toEqual(futureValues(stored));
    expect(pasted).toEqual(before);
    expect(JSON.stringify(pasted)).not.toMatch(/unknown/);
  });

  it('cut and paste in the same note keeps them too', () => {
    const source = open(noteFromTheFuture());
    const before = saved(source);

    const data = clipboard();
    source.commands.selectAll();
    fire(source, 'cut', data);
    expect(futureValues(saved(source))).toEqual([]);
    source.commands.selectAll();
    fire(source, 'paste', data);

    expect(saved(source)).toEqual(before);
  });

  it('a pasted unknown attribute never sets an attribute this version knows', () => {
    const target = open({ type: 'doc', content: [{ type: 'paragraph' }] });
    const forged = JSON.stringify({ href: 'javascript:alert(1)', level: 1 }).replace(/"/g, '&quot;');
    target.commands.setContent(`<h2 data-unknown-attrs="${forged}"><a href="https://example.com" data-unknown-attrs="${forged}">Plan</a></h2>`);

    const [heading] = saved(target).content!;
    expect(heading.attrs).toMatchObject({ level: 2 });
    expect(heading.content?.[0].marks?.[0].attrs).toMatchObject({ href: 'https://example.com', level: 1 });
  });

  it('a pasted unknown attribute with damaged data is dropped, never pasted as something else', () => {
    const target = open({ type: 'doc', content: [{ type: 'paragraph' }] });
    target.commands.setContent('<p data-unknown-attrs="{oops">One</p><p data-unknown-attrs="[1,2]">Two</p><p data-unknown-attrs="&quot;x&quot;">Three</p>');

    const p = (words: string): Json => ({ type: 'paragraph', attrs: { variant: null }, content: [text(words)] });
    expect(saved(target).content).toEqual([p('One'), p('Two'), p('Three')]);
  });
});
