import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { AtSign, ChevronDown, Heading, IndentDecrease, IndentIncrease, List, ListChecks, Plus, Redo2, Undo2 } from 'lucide-react';
import { linkSelectionToObject } from '../../lib/editor/linkSelection';
import { Bold, Italic } from '../../lib/icons/ui';
import { liftLine } from '../../lib/phone/caret';
import { SelectionBarTools, Tool } from './SelectionBar';
import { slashPluginKey } from './SlashCommand';

/** Opens the menu of blocks, as a typed / does; or takes that / away again. */
function toggleBlocks(editor: Editor): void {
  const menu = slashPluginKey.getState(editor.state) as { active: boolean; range: { from: number; to: number } } | undefined;
  if (menu?.active) {
    editor.chain().focus().deleteRange(menu.range).run();
    return;
  }
  const { $from } = editor.state.selection;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ').slice(-1);
  const typed = before && before !== ' ' ? ' /' : '/'; // in the middle of a word a / opens nothing
  editor.chain().focus().command(({ tr }) => { tr.insertText(typed); return true; }).run();
}

/**
 * What a phone's keyboard has no keys for, held right above it while a note is written: blocks, marks, links, undo.
 * With text selected, what changes that text (the desktop's {@link SelectionBarTools}).
 */
export function PhoneTools({ editor }: { editor: Editor }): ReactElement | null {
  const bar = useRef<HTMLDivElement>(null);
  const [isInside, setInside] = useState(false); // the field for a web address is in the bar itself
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      isWriting: e.isFocused && e.isEditable,
      isPicked: !e.state.selection.empty && e.state.selection instanceof TextSelection && !e.isActive('codeBlock'),
      blocks: Boolean((slashPluginKey.getState(e.state) as { active: boolean } | undefined)?.active),
      todo: e.isActive('taskList'), bullets: e.isActive('bulletList'), heading: e.isActive('heading'),
      bold: e.isActive('bold'), italic: e.isActive('italic'),
      item: e.isActive('taskItem') ? 'taskItem' : e.isActive('listItem') ? 'listItem' : null,
    }),
  });
  const isShown = s.isWriting || isInside;

  // The keyboard and this bar cover the end of the page, and the browser counts neither: the line is lifted over them.
  useEffect(() => {
    if (!isShown) return;
    const lift = () => {
      if (!bar.current || editor.isDestroyed) return;
      liftLine(editor.view.dom.closest('.app-scroll'), editor.view.coordsAtPos(editor.state.selection.head).bottom, bar.current);
    };
    lift();
    editor.on('selectionUpdate', lift);
    editor.on('update', lift);
    window.visualViewport?.addEventListener('resize', lift);
    return () => {
      editor.off('selectionUpdate', lift);
      editor.off('update', lift);
      window.visualViewport?.removeEventListener('resize', lift);
    };
  }, [editor, isShown]);

  if (!isShown) return null;
  const chain = () => editor.chain().focus();
  const { item } = s;
  const isAboutText = s.isPicked || isInside;
  return createPortal(
    <div ref={bar} className="phone-tools" role="toolbar" aria-label="Writing tools"
      onFocus={() => setInside(true)} onBlur={() => setInside(false)}>
      {/* Another row starts from its start, not from where this one was scrolled to. */}
      <div key={isAboutText ? 'text' : 'blocks'} className="phone-tools__row">
        {isAboutText ? <SelectionBarTools editor={editor} onRewrite={() => {}} /> : (
          <>
            <Tool label="Add a block" active={s.blocks} onRun={() => toggleBlocks(editor)}><Plus /></Tool>
            <Tool label="To-do" active={s.todo} onRun={() => chain().toggleTaskList().run()}><ListChecks /></Tool>
            <Tool label="Bulleted list" active={s.bullets} onRun={() => chain().toggleBulletList().run()}><List /></Tool>
            {item && <Tool label="Indent" onRun={() => chain().sinkListItem(item).run()}><IndentIncrease /></Tool>}
            {item && <Tool label="Outdent" onRun={() => chain().liftListItem(item).run()}><IndentDecrease /></Tool>}
            <Tool label="Heading" active={s.heading} onRun={() => chain().toggleHeading({ level: 2 }).run()}><Heading /></Tool>
            <Tool label="Bold" active={s.bold} onRun={() => chain().toggleBold().run()}><Bold /></Tool>
            <Tool label="Italic" active={s.italic} onRun={() => chain().toggleItalic().run()}><Italic /></Tool>
            <Tool label="Link to object" onRun={() => linkSelectionToObject(editor)}><AtSign /></Tool>
            <Tool label="Undo" onRun={() => chain().undo().run()}><Undo2 /></Tool>
            <Tool label="Redo" onRun={() => chain().redo().run()}><Redo2 /></Tool>
          </>
        )}
      </div>
      <button type="button" className="phone-tools__down" aria-label="Hide keyboard"
        onMouseDown={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}><ChevronDown /></button>
    </div>,
    document.body,
  );
}
