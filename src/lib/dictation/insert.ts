import type { Editor, JSONContent } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';

const BULLET = /^[-*•]\s+(.+)$/;
const NUMBERED = /^\d+[.)]\s+(.+)$/;

const paragraph = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });

/** Tidied dictation as blocks: lines starting "- " or "1. " become a list, every other line a paragraph. */
export function dictationBlocks(text: string): JSONContent[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).reduce<JSONContent[]>((blocks, line) => {
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const item = (bullet ?? numbered)?.[1];
    if (item === undefined) return [...blocks, paragraph(line)];
    const kind = bullet ? 'bulletList' : 'orderedList';
    const li: JSONContent = { type: 'listItem', content: [paragraph(item)] };
    const last = blocks.at(-1);
    return last?.type === kind
      ? [...blocks.slice(0, -1), { ...last, content: [...(last.content ?? []), li] }]
      : [...blocks, { type: kind, content: [li] }];
  }, []);
}

/** A space before the dictated words when they would otherwise stick to the word before the caret. */
export function spaced(before: string, text: string): string {
  return before !== '' && !/\s$/.test(before) && !/^[\s.,;:!?)]/.test(text) ? ` ${text}` : text;
}

/**
 * Puts dictated text at the caret as if typed: one paragraph's worth inline, more as blocks. It is
 * one step of its own in the editor's history, so one undo takes the whole of it away.
 * False when the editor can no longer take it (closed, read-only).
 */
export function insertDictation(editor: Editor, text: string): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const blocks = dictationBlocks(text);
  if (blocks.length === 0) return true;
  const { $from } = editor.state.selection;
  const inline = blocks.length === 1 && blocks[0].type === 'paragraph';
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
  // JSON, never a string: TipTap would read a string as HTML ("<" lost, spaces collapsed).
  const content = inline ? [{ type: 'text', text: spaced(before, blocks[0].content?.[0]?.text ?? '') }] : blocks;
  const done = editor.chain().focus().command(({ tr }) => { closeHistory(tr); return true; }).insertContent(content).run();
  // Typing straight after starts a step of its own too, instead of joining the dictation's.
  if (done) editor.view.dispatch(closeHistory(editor.state.tr));
  return done;
}
