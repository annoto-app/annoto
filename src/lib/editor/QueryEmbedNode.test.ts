// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { QueryEmbedNode } from './QueryEmbedNode';

function makeEditor() {
  return new Editor({
    extensions: [Document, Paragraph, Text, QueryEmbedNode],
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
  });
}

describe('QueryEmbedNode', () => {
  it('is named queryEmbed', () => {
    expect(QueryEmbedNode.name).toBe('queryEmbed');
  });

  it('round-trips a queryId attribute through JSON', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'queryEmbed', attrs: { queryId: 'q-1' } }],
    });
    const json = editor.getJSON() as { content?: { type: string; attrs?: { queryId?: unknown } }[] };
    expect(json.content?.[0]?.type).toBe('queryEmbed');
    expect(json.content?.[0]?.attrs?.queryId).toBe('q-1');
    editor.destroy();
  });

  it('defaults queryId to null when absent', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'queryEmbed' }],
    });
    const json = editor.getJSON() as { content?: { attrs?: { queryId?: unknown } }[] };
    expect(json.content?.[0]?.attrs?.queryId).toBeNull();
    editor.destroy();
  });

  it('serializes to a div[data-query-embed]', () => {
    const editor = makeEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'queryEmbed', attrs: { queryId: 'q-2' } }],
    });
    const html = editor.getHTML();
    expect(html).toContain('data-query-embed');
    expect(html).toContain('q-2');
    editor.destroy();
  });

  it('parses back a div[data-query-embed] with data-query-id', () => {
    const editor = makeEditor();
    editor.commands.setContent('<div data-query-embed data-query-id="q-3"></div>');
    const json = editor.getJSON() as { content?: { type: string; attrs?: { queryId?: unknown } }[] };
    const node = json.content?.find((n) => n.type === 'queryEmbed');
    expect(node?.attrs?.queryId).toBe('q-3');
    editor.destroy();
  });

  it.each(['beforeinput', 'paste', 'cut'])('lets no %s through to the note while the focus is in the collection', (type) => {
    const editor = makeEditor();
    document.body.append(editor.view.dom);
    const cell = Object.assign(document.createElement('div'), { tabIndex: 0 });
    editor.view.dom.append(cell);
    const field = document.createElement('input');
    cell.append(field);
    const edits = (at: HTMLElement) => at.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));

    cell.focus();
    expect(edits(editor.view.dom)).toBe(false); // where WebKit sends it
    expect(edits(cell)).toBe(false); // where Chromium does
    field.focus();
    expect(edits(field)).toBe(true);
    editor.destroy();
  });

  it('leaves typing in the note itself alone', () => {
    const editor = makeEditor();
    document.body.append(editor.view.dom);
    editor.view.dom.focus();
    expect(editor.view.dom.dispatchEvent(new Event('beforeinput', { bubbles: true, cancelable: true }))).toBe(true);
    editor.destroy();
  });
});
