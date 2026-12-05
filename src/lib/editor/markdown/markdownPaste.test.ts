// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import { richDocExtensions } from '../extensions';
import { pasteMarkdown, shouldPasteAsMarkdown } from './markdownPaste';

const editorWith = (content: object) => new Editor({ extensions: richDocExtensions(''), content });

describe('shouldPasteAsMarkdown', () => {
  it('reads plain Markdown, and Markdown a code editor only coloured', () => {
    expect(shouldPasteAsMarkdown('# Plan\n- a', '')).toBe(true);
    expect(shouldPasteAsMarkdown('# Plan\n- a', '<div style="color:#333"><span># Plan</span><br><span>- a</span></div>')).toBe(true);
  });

  it('leaves rich copies, plain prose and empty pastes alone', () => {
    expect(shouldPasteAsMarkdown('# Plan', '<h1>Plan</h1>')).toBe(false);
    expect(shouldPasteAsMarkdown('Just words', '')).toBe(false);
    expect(shouldPasteAsMarkdown('  ', '')).toBe(false);
  });
});

describe('pasteMarkdown', () => {
  it('turns a chat answer into headings, a to-do list and a link, at the cursor', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(pasteMarkdown(editor.view, '## Next steps\n\n- [ ] Call the **marina**\n- [x] Book [the berth](https://example.com/berth)')).toBe(true);
    const html = editor.getHTML();
    expect(html).toContain('<h2>Next steps</h2>');
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('<strong>marina</strong>');
    expect(html).toContain('href="https://example.com/berth"');
    // The to-dos got their ids, so they show in Tasks.
    const ids: unknown[] = [];
    editor.state.doc.descendants((n) => { if (n.type.name === 'taskItem') ids.push(n.attrs.id); });
    expect(ids).toHaveLength(2);
    expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);
  });

  it('turns a pasted GFM table into a table, the text around it kept', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(pasteMarkdown(editor.view, 'Team:\n\n| Name | Role |\n| --- | ---: |\n| Ada | Lead |\n\nDone.')).toBe(true);
    expect(editor.state.doc.content.content.map((n) => n.type.name)).toEqual(['paragraph', 'table', 'paragraph']);
    const html = editor.getHTML();
    expect(html).toContain('<th colspan="1" rowspan="1"><p>Name</p></th>');
    expect(html).toContain('text-align: right');
    expect(editor.getText()).toContain('Ada');
  });

  it('a table alone pastes as a table, also into a line with text', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Before' }] }] });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(pasteMarkdown(editor.view, '| a | b |\n|---|---|\n| 1 | 2 |')).toBe(true);
    const doc = editor.state.doc;
    expect(doc.content.content.map((n) => n.type.name)).toContain('table');
    expect(doc.textContent).toContain('Before');
    const table = doc.content.content.find((n) => n.type.name === 'table')!;
    expect(table.childCount).toBe(2);
    expect(table.child(0).childCount).toBe(2);
  });

  it('in a table cell, a Markdown table stays text instead of nesting a table', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'paragraph' }] });
    pasteMarkdown(editor.view, '| a | b |\n|---|---|\n| 1 | 2 |');
    expect(editor.state.selection.$from.parent.textContent).toBe('2'); // the caret ends in the last cell
    expect(pasteMarkdown(editor.view, '| c | d |\n|---|---|')).toBe(false);
    expect(pasteMarkdown(editor.view, '- a list is fine')).toBe(true);
    let tables = 0;
    editor.state.doc.descendants((n) => { if (n.type.name === 'table') tables++; });
    expect(tables).toBe(1);
  });

  it('pastes into a code block as the text it is', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'codeBlock', attrs: { language: null } }] });
    editor.commands.setTextSelection(1);
    expect(pasteMarkdown(editor.view, '# not a heading')).toBe(false);
  });

  it('one undo takes the whole paste back', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Before' }] }] });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    pasteMarkdown(editor.view, '\n- one\n- two');
    expect(editor.getHTML()).toContain('<ul>');
    editor.commands.undo();
    expect(editor.getHTML()).toBe('<p>Before</p>');
  });
  it('the editor reads a paste of plain Markdown, and leaves a rich copy to the HTML parser', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'paragraph' }] });
    const paste = (data: Record<string, string>) => {
      const event = { clipboardData: { files: [], getData: (type: string) => data[type] ?? '' } } as unknown as ClipboardEvent;
      return editor.view.someProp('handlePaste', (f) => f(editor.view, event, Slice.empty)) ?? false;
    };
    expect(paste({ 'text/plain': '<h1>x</h1>', 'text/html': '<h1>Plan</h1>' })).toBe(false);
    expect(paste({ 'text/plain': '# Plan\n- a' })).toBe(true);
    expect(editor.getHTML()).toContain('<h1>Plan</h1>');
  });
});
