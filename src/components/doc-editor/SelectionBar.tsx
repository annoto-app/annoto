import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { linkSelectionToObject } from '../../lib/editor/linkSelection';
import { Strikethrough, Highlighter, AtSign, Type, AudioLines } from 'lucide-react';
import { DICTATE_EVENT } from '../../lib/dictation/targets';
import { shortcutLabel } from '../settings/keys';
import { Bold, Italic, Code, Link2, Check, X } from '../../lib/icons/ui';

interface ToolProps {
  label: string;
  shortcut?: string;
  active?: boolean;
  onRun: () => void;
  children: ReactNode;
}

/** One icon in the pill. The label shows as a tooltip on hover (bencho dock). */
function Tool({ label, shortcut, active, onRun, children }: ToolProps): ReactElement {
  return (
    <button
      type="button"
      className="sel-bar__btn"
      aria-label={label}
      aria-pressed={active}
      data-tip={shortcut ? `${label}  ${shortcut}` : label}
      // mousedown keeps the editor selection (a click would blur it first)
      onMouseDown={(e) => { e.preventDefault(); onRun(); }}
    >
      {children}
    </button>
  );
}

/**
 * The formatting pill that appears over a text selection: marks, web link,
 * link-to-object. Split from {@link SelectionBar} so it can be tested without
 * the floating positioning.
 */
export function SelectionBarTools({ editor }: { editor: Editor }): ReactElement {
  const [linking, setLinking] = useState<string | null>(null);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'),
      code: e.isActive('code'), highlight: e.isActive('highlight'), link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
    }),
  });
  const chain = () => editor.chain().focus();

  if (linking != null) {
    const apply = () => {
      const url = linking.trim();
      if (url) chain().extendMarkRange('link').setLink({ href: /^[a-z]+:/i.test(url) ? url : `https://${url}` }).run();
      else chain().extendMarkRange('link').unsetLink().run();
      setLinking(null);
    };
    return (
      <div className="sel-bar__link">
        <input
          autoFocus
          aria-label="Link URL"
          placeholder="Paste a link…"
          value={linking}
          onChange={(e) => setLinking(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); apply(); }
            if (e.key === 'Escape') { e.preventDefault(); setLinking(null); editor.commands.focus(); }
          }}
        />
        <Tool label="Apply link" onRun={apply}><Check size={15} /></Tool>
        <Tool label="Cancel" onRun={() => { setLinking(null); editor.commands.focus(); }}><X size={15} /></Tool>
      </div>
    );
  }

  return (
    <>
      <Tool label="Bold" shortcut="⌘B" active={s.bold} onRun={() => chain().toggleBold().run()}><Bold size={15} /></Tool>
      <Tool label="Italic" shortcut="⌘I" active={s.italic} onRun={() => chain().toggleItalic().run()}><Italic size={15} /></Tool>
      <Tool label="Strikethrough" shortcut="⌘⇧S" active={s.strike} onRun={() => chain().toggleStrike().run()}><Strikethrough size={15} /></Tool>
      <Tool label="Code" shortcut="⌘E" active={s.code} onRun={() => chain().toggleCode().run()}><Code size={15} /></Tool>
      <Tool label="Highlight" shortcut="⌘⇧H" active={s.highlight} onRun={() => chain().toggleHighlight().run()}><Highlighter size={15} /></Tool>
      <span className="sel-bar__sep" aria-hidden="true" />
      <Tool label="Link" active={s.link} onRun={() => setLinking(s.href)}><Link2 size={15} /></Tool>
      <Tool label="Link to object" shortcut="[[" onRun={() => linkSelectionToObject(editor)}><AtSign size={15} /></Tool>
      <span className="sel-bar__sep" aria-hidden="true" />
      {/* Command mode: say how to change the selection ("make it shorter", "translate to English"). */}
      <Tool label="Edit by voice" shortcut={shortcutLabel('dictate')} onRun={() => editor.view.dom.dispatchEvent(new CustomEvent(DICTATE_EVENT, { bubbles: true }))}><AudioLines size={15} /></Tool>
    </>
  );
}

const BAR_KEY = 'selectionBar';

export interface SelectionRange {
  from: number;
  to: number;
}

/**
 * Over a text selection sits a small chip, not the whole toolbar (selecting is
 * also for copying or re-reading). Clicking the chip — or right-clicking the
 * selection, see DocEditor — opens the formatting pill for that range; it
 * collapses back as soon as the selection moves.
 */
export function SelectionBar({ editor, openFor, onOpen }: {
  editor: Editor;
  openFor: SelectionRange | null;
  onOpen: (range: SelectionRange) => void;
}): ReactElement {
  const sel = useEditorState({ editor, selector: ({ editor: e }) => ({ from: e.state.selection.from, to: e.state.selection.to }) });
  const open = openFor != null && openFor.from === sel.from && openFor.to === sel.to;

  // The pill is wider than the chip: re-centre it once the new content is in the DOM.
  useEffect(() => {
    editor.view.dispatch(editor.state.tr.setMeta(BAR_KEY, 'updatePosition'));
  }, [editor, open]);

  const shouldShow = ({ state }: { state: Editor['state'] }): boolean => {
    const { selection } = state;
    if (selection.empty || !(selection instanceof TextSelection)) return false;
    return editor.isEditable && !editor.isActive('codeBlock');
  };

  // Anchor to the end of the selection, where the pointer was released: the chip sits
  // just after the last character, and the pill opens centred over that spot.
  const selectionEnd = () => {
    // The menu repositions on a delay — the editor may be gone by then (note closed right after selecting).
    // A plain rect, not `new DOMRect()`: by then the window itself may be gone too (jsdom teardown in tests).
    if (editor.isDestroyed) {
      const none: DOMRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
      return { getBoundingClientRect: () => none, getClientRects: () => [none] };
    }
    const { left, top, bottom } = editor.view.coordsAtPos(editor.state.selection.to, -1);
    const rect = new DOMRect(left, top, 0, bottom - top);
    return { getBoundingClientRect: () => rect, getClientRects: () => [rect] };
  };

  return (
    <BubbleMenu editor={editor} pluginKey={BAR_KEY} shouldShow={shouldShow} getReferencedVirtualElement={selectionEnd}
      options={open ? { placement: 'top', offset: 8, flip: true, shift: { padding: 8 } } : { placement: 'top-start', offset: { mainAxis: -8, crossAxis: 3 }, flip: true, shift: { padding: 8 } }}
      className={open ? 'sel-bar sel-bar--open' : 'sel-bar'} role="toolbar" aria-label="Format selection">
      {open ? <SelectionBarTools editor={editor} /> : (
        <button
          type="button"
          className="sel-bar__chip"
          aria-label="Format selection"
          aria-expanded={false}
          onMouseDown={(e) => { e.preventDefault(); onOpen({ from: sel.from, to: sel.to }); }}
        >
          <Type size={12} strokeWidth={2.25} />
        </button>
      )}
    </BubbleMenu>
  );
}
