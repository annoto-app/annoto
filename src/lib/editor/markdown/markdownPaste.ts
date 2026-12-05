import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Slice } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { looksLikeMarkdown, parseMarkdown } from './parseMarkdown';

/** HTML that carries structure: a rich copy (a web page, another note) pastes as HTML, as before. */
const SEMANTIC_HTML = /<(h[1-6]|p|ul|ol|li|strong|b|em|i|a|blockquote|pre|code|table)[\s>]/i;

/** Pastes Markdown as text with no structure behind it: a chat's Copy button, a .md file, a terminal. HTML from a
 *  code editor only colours the text (divs and spans), so its Markdown is read too. */
export function shouldPasteAsMarkdown(text: string, html: string): boolean {
  if (!text.trim() || (html && SEMANTIC_HTML.test(html))) return false;
  return looksLikeMarkdown(text);
}

export function pasteMarkdown(view: EditorView, text: string): boolean {
  const { schema, selection } = view.state;
  if (selection.$from.parent.type.spec.code) return false; // in a code block, text stays text
  const nodes = parseMarkdown(text);
  if (nodes.length === 0) return false;
  const doc = schema.nodeFromJSON({ type: 'doc', content: nodes });
  view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(doc.content)).scrollIntoView().setMeta('uiEvent', 'paste'));
  return true;
}

/** Markdown pasted as plain text becomes headings, lists, to-dos, quotes, code and links. */
export const MarkdownPaste = Extension.create({
  name: 'markdownPaste',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('markdownPaste'),
        props: {
          handlePaste(view, event) {
            const data = event.clipboardData;
            if (!data || data.files.length > 0) return false; // a screenshot or file: MediaDrop's
            const text = data.getData('text/plain');
            if (!shouldPasteAsMarkdown(text, data.getData('text/html'))) return false;
            return pasteMarkdown(view, text);
          },
        },
      }),
    ];
  },
});
