import type { Editor } from '@tiptap/react';
import type { ProseMirrorJSON } from '../../types/domain';
import type { DictationTarget } from '../../stores/useDictationStore';
import { dictationBlocks, insertDictation, spaced } from './insert';

/** Asked from inside the editor (the slash menu's Dictate, the selection's microphone): dispatched
 *  on the editor's element, it bubbles to the window, where Dictation starts hands-free. */
export const DICTATE_EVENT = 'annoto:dictate';

/** An Inbox entry's title past this many characters is cut, and the whole text goes in its page. */
const TITLE_MAX = 80;
const LIST_MARK = /^([-*•]|\d+[.)])\s+/;

/** A TipTap editor (a note, a capture box): the caret's paragraph so far, the selection. */
export function editorTarget(editor: Editor): DictationTarget | undefined {
  if (editor.isDestroyed || !editor.isEditable) return undefined;
  const { from, to, $from } = editor.state.selection;
  const selection = editor.state.doc.textBetween(from, to, '\n');
  return {
    before: $from.parent.textBetween(0, $from.parentOffset, undefined, ' '),
    selection,
    insert: (text) => {
      if (editor.isDestroyed) return false;
      // An edit replaces the text that was selected, even if the caret moved while listening.
      const doc = editor.state.doc;
      if (selection && to <= doc.content.size && doc.textBetween(from, to, '\n') === selection) editor.commands.setTextSelection({ from, to });
      return insertDictation(editor, text);
    },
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
