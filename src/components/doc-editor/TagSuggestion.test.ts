import { describe, it, expect, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../../lib/editor/extensions';
import { allowTagMenu, createTagSuggestion } from './TagSuggestion';
import type { TagRow } from '../../lib/tags/suggest';

function editorWith(content: object[]): Editor {
  return new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content } });
}
const para = (text: string, marks?: object[]) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });

/** allowTagMenu for the `#…` that ends the first block's text. */
function allowsAtEnd(editor: Editor): boolean {
  const end = editor.state.doc.firstChild!.nodeSize - 1;
  const text = editor.state.doc.firstChild!.textContent;
  return allowTagMenu(editor.state, { from: 1 + text.lastIndexOf('#'), to: end });
}

describe('allowTagMenu', () => {
  it('opens after a space, as soon as # is typed', () => {
    expect(allowsAtEnd(editorWith([para('Plan #')]))).toBe(true);
    expect(allowsAtEnd(editorWith([para('Plan #desi')]))).toBe(true);
  });

  it('waits for a letter at the start of a line, where "# " makes a heading', () => {
    expect(allowsAtEnd(editorWith([para('#')]))).toBe(false);
    expect(allowsAtEnd(editorWith([para('#d')]))).toBe(true);
  });

  it('stays shut for a number and in code', () => {
    expect(allowsAtEnd(editorWith([para('Fixes #42')]))).toBe(false);
    expect(allowsAtEnd(editorWith([{ type: 'codeBlock', content: [{ type: 'text', text: 'x #include' }] }]))).toBe(false);
    expect(allowsAtEnd(editorWith([para('color #fff', [{ type: 'code' }])]))).toBe(false);
  });
});

describe('createTagSuggestion', () => {
  type Cmd = (p: { editor: Editor; range: { from: number; to: number }; props: TagRow }) => void;
  const ext = (onTag = vi.fn(), getRows: (q: string) => TagRow[] | null = () => []) => ({
    onTag,
    opts: (createTagSuggestion({ getRows, onTag }).options as { suggestion: { command: Cmd; char: string; items: (p: { query: string }) => TagRow[] } }).suggestion,
  });

  it('opens on #', () => {
    expect(ext().opts.char).toBe('#');
  });

  it('removes the typed #text and tags the object with the picked tag', () => {
    const { opts, onTag } = ext();
    const editor = editorWith([para('Plan #des')]);
    opts.command({ editor, range: { from: 6, to: 10 }, props: { kind: 'tag', tag: { id: 't1', name: 'design', color: null, createdAt: '' }, uses: 2 } });
    expect(editor.state.doc.textContent).toBe('Plan ');
    expect(onTag).toHaveBeenCalledWith('design');
  });

  it('creates a tag from the create row', () => {
    const { opts, onTag } = ext();
    const editor = editorWith([para('Plan #Zürich')]);
    opts.command({ editor, range: { from: 6, to: 13 }, props: { kind: 'create', name: 'Zürich' } });
    expect(onTag).toHaveBeenCalledWith('Zürich');
  });

  it('asks for the rows of what was typed, and has none where nothing can be tagged', () => {
    const getRows = vi.fn(() => null);
    expect(ext(vi.fn(), getRows).opts.items({ query: 'de' })).toEqual([]);
    expect(getRows).toHaveBeenCalledWith('de');
  });
});
