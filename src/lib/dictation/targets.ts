import type { Editor } from '@tiptap/react';
import type { ProseMirrorJSON } from '../../types/domain';
import type { DictationTarget } from '../../stores/useDictationStore';
import { applyRewrite, selectedText } from '../ai/rewrite';
import { rewriteReview } from '../editor/rewriteReview';
import { dictationBlocks, insertDictation, spaced } from './insert';

/** Asked from inside the editor (the slash menu's Dictate, the selection's microphone): dispatched
 *  on the editor's element, it bubbles to the window, where Dictation starts hands-free. */
export const DICTATE_EVENT = 'annoto:dictate';

/** An Inbox entry's title past this many characters is cut, and the whole text goes in its page. */
const TITLE_MAX = 80;
const LIST_MARK = /^([-*•]|\d+[.)])\s+/;

/** A TipTap editor (a note, a capture box): the caret's paragraph so far, the selection. A
 *  selection goes to the model as Rewrite sends it (links to objects as `[[Title]]`, date pills),
 *  and the edit takes its place the same way, keeping those links. */
export function editorTarget(editor: Editor): DictationTarget | undefined {
  if (editor.isDestroyed || !editor.isEditable) return undefined;
  const { empty, $from } = editor.state.selection;
  // A text just rewritten counts as selected while its review is open: what is said next changes it again.
  const rewritten = empty ? rewriteReview(editor.state) : null;
  const selected = rewritten ? selectedText(editor, rewritten) : empty ? null : selectedText(editor);
  return {
    before: $from.parent.textBetween(0, $from.parentOffset, undefined, ' '),
    selection: selected?.text ?? '',
    // An edit replaces the text that was selected, even if the caret moved while listening; if that
    // text changed meanwhile, nothing is replaced and the edit is shown to copy.
    insert: (text) => (selected ? applyRewrite(editor, selected, text) : insertDictation(editor, text)),
  };
}

/** Tidied text on one line, for a field that has only one: list items run on after the colon. */
export function oneLine(text: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.reduce((out, line, i) => {
    const item = line.replace(LIST_MARK, '');
    if (i === 0) return item;
    return `${out}${/[:,]$/.test(out) ? ' ' : ', '}${item}`;
  }, '');
}

type TextField = HTMLInputElement | HTMLTextAreaElement;
const TYPED = new Set(['text', 'search', 'url', 'email', '']);

function isTextField(el: Element | null): el is TextField {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && TYPED.has(el.type);
}

/** A plain text field: the text goes where the caret was, replacing the selection, as if typed. */
export function fieldTarget(el: TextField): DictationTarget | undefined {
  if (el.disabled || el.readOnly) return undefined;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  return {
    before: el.value.slice(0, start),
    selection: el.value.slice(start, end),
    insert: (text) => {
      if (!el.isConnected || el.disabled || el.readOnly) return false;
      const piece = spaced(el.value.slice(0, start), el instanceof HTMLInputElement ? oneLine(text) : text);
      el.focus();
      el.setSelectionRange(start, end);
      // execCommand keeps the field's own undo and fires the input event React listens to.
      if (!document.execCommand?.('insertText', false, piece)) {
        el.setRangeText(piece, start, end, 'end');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return true;
    },
  };
}

/** Where the caret is in this window: a TipTap editor or a text field; undefined elsewhere. */
export function focusedTarget(doc: Document = document): DictationTarget | undefined {
  const active = doc.activeElement;
  const editable = active?.closest('.ProseMirror') as (HTMLElement & { editor?: Editor }) | null | undefined;
  if (editable?.editor) return editorTarget(editable.editor);
  return isTextField(active) ? fieldTarget(active) : undefined;
}

/** Dictated text as an Inbox entry: the first line its title (cut when long), the rest its page. */
export function inboxEntry(text: string): { title: string; page: ProseMirrorJSON | null } {
  const blocks = dictationBlocks(text);
  const [first, ...rest] = blocks;
  const firstText = first?.type === 'paragraph' ? (first.content?.[0]?.text ?? '') : '';
  if (firstText && firstText.length <= TITLE_MAX) {
    return { title: firstText, page: rest.length ? { type: 'doc', content: rest as ProseMirrorJSON[] } : null };
  }
  const flat = oneLine(text);
  const cut = flat.slice(0, TITLE_MAX).replace(/\s+\S*$/, '');
  return { title: `${cut || flat.slice(0, TITLE_MAX)}…`, page: { type: 'doc', content: blocks as ProseMirrorJSON[] } };
}

/** Nowhere to type in view: the text becomes an Inbox entry, as from the launcher. */
export function inboxTarget(capture: (title: string, page: ProseMirrorJSON | null) => Promise<void>): DictationTarget {
  return {
    before: '',
    selection: '',
    doneNotice: 'Added to the Inbox.',
    insert: async (text) => {
      const { title, page } = inboxEntry(text);
      try {
        await capture(title, page);
        return true;
      } catch {
        return false;
      }
    },
  };
}
