import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Slice, type Node as PmNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { parseMarkdown } from '../editor/markdown/parseMarkdown';
import { reviewsRewrites, showRewrite } from '../editor/rewriteReview';
import { dueDateText } from '../export/markdown';
import type { ProseMirrorJSON } from '../../types/domain';

/** Opens the selection bar on Rewrite (DocEditor). Fixed, like ⌘F. */
export const REWRITE_COMBO = 'Mod+KeyJ';

/** One of the ready-made rewrites in the selection bar. The instruction goes to the model as typed. */
export interface RewritePreset {
  label: string;
  instruction: string;
  /** The list that comes back becomes to-dos. */
  todos?: boolean;
}

export const REWRITE_PRESETS: readonly RewritePreset[] = [
  { label: 'Fix spelling and grammar', instruction: 'fix the spelling and grammar, change nothing else' },
  { label: 'Make it shorter', instruction: 'make it shorter' },
  { label: 'Make it clearer', instruction: 'make it clearer and easier to read' },
  { label: 'Translate into English', instruction: 'translate it into English' },
  { label: 'Turn into a list', instruction: 'turn it into a list' },
  { label: 'Turn into to-dos', instruction: 'turn it into a list of tasks, one per line', todos: true },
];

/** The selected text as the model reads it: one line per block, links to objects as `[[Title]]`. */
export interface SelectedText {
  from: number;
  to: number;
  text: string;
  /** The links to objects in it, by title: one the answer keeps comes back as the same link. */
  links: Record<string, ProseMirrorJSON>;
}

/** Inline atoms as the Markdown that reads back into them: a link to an object, a date pill, a line break. */
function leafText(leaf: PmNode): string {
  switch (leaf.type.name) {
    case 'wikilink': return `[[${String(leaf.attrs.label)}]]`;
    case 'dueDate': return dueDateText(leaf.attrs) ?? '';
    case 'hardBreak': return '\n';
    default: return '';
  }
}

function textOf(editor: Editor, from: number, to: number): string {
  return editor.state.doc.textBetween(from, to, '\n', leafText);
}

/** `range`: the selection, unless a text just rewritten stands for it. */
export function selectedText(editor: Editor, range: { from: number; to: number } = editor.state.selection): SelectedText {
  const { from, to } = range;
  const links: Record<string, ProseMirrorJSON> = {};
  editor.state.doc.nodesBetween(from, to, (n) => {
    if (n.type.name === 'wikilink') links[String(n.attrs.label)] = n.toJSON() as ProseMirrorJSON;
  });
  return { from, to, text: textOf(editor, from, to), links };
}

const LIST_MARK = /^\s*(?:[-*+•]|\d{1,9}[.)])\s+(?:\[[ xX/]\]\s+)?/;
/** Lines that stay together as one block in Markdown: list items, table rows. */
const JOINED = /^\s*(?:[-*+]|\d{1,9}[.)]|\|)\s?/;

/** Each line a to-do: list marks and boxes the model wrote are replaced by an open box. */
export function asTodos(text: string): string {
  return text.split('\n').map((l) => l.replace(LIST_MARK, '').trim()).filter(Boolean).map((l) => `- [ ] ${l}`).join('\n');
}

/**
 * The model's answer as Markdown blocks. The selection went out one line per block, and the answer
 * comes back the same way, so every line is a paragraph of its own; list items and table rows stay
 * together. ponytail: a fenced code block in the answer splits into paragraphs; no rewrite asks for one.
 */
export function rewriteMarkdown(text: string): string {
  const lines = text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  return lines.reduce((out, line, i) => (i === 0 ? line : `${out}${JOINED.test(line) && JOINED.test(lines[i - 1]) ? '\n' : '\n\n'}${line}`), '');
}

/**
 * Puts `answer` where `selected` was, as one undo step. In a note the caret goes after it and what changed is shown
 * (rewriteReview); elsewhere (a capture box) it is selected, to be read, changed again or undone. False when that text is no longer there (edited meanwhile, the note closed):
 * nothing is replaced then.
 */
export function applyRewrite(editor: Editor, selected: SelectedText, answer: string, todos = false): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { doc, schema } = editor.state;
  if (selected.to > doc.content.size || textOf(editor, selected.from, selected.to) !== selected.text) return false;
  const wikilink = (target: string, _alias: string | null, embed: boolean) => (embed ? null : selected.links[target] ?? null);
  const nodes = parseMarkdown(rewriteMarkdown(todos ? asTodos(answer) : answer), { wikilink });
  if (nodes.length === 0) return false;
  const content = schema.nodeFromJSON({ type: 'doc', content: nodes }).content;
  const tr = closeHistory(editor.state.tr.setSelection(TextSelection.create(doc, selected.from, selected.to)));
  tr.replaceSelection(Slice.maxOpen(content, false));
  const end = tr.mapping.map(selected.to);
  const reviews = reviewsRewrites(editor.state);
  const after = TextSelection.between(tr.doc.resolve(reviews ? end : selected.from), tr.doc.resolve(end));
  tr.setSelection(after).scrollIntoView();
  editor.view.dispatch(tr);
  // Typing straight after starts a step of its own, so one ⌘Z takes back the rewrite alone.
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.commands.focus();
  if (reviews) showRewrite(editor, selected.text, selected.from, after.to, leafText);
  return true;
}
