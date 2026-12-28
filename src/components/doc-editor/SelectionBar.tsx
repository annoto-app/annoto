import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { linkSelectionToObject } from '../../lib/editor/linkSelection';
import { Strikethrough, Highlighter, AtSign, Type, AudioLines, Sparkles } from 'lucide-react';
import { RewritePanel } from './RewritePanel';
import { BAR_KEY } from './barKey';
import { isPhone } from '../../hooks/usePhone';
import { useWritingModel } from '../../hooks/useWritingModel';
import { REWRITE_COMBO } from '../../lib/ai/rewrite';
import { DICTATE_EVENT } from '../../lib/dictation/targets';
import { isMac, shortcutLabel } from '../settings/keys';
import { formatCombo } from '../../lib/keymap/keymap';
import { growFrom, type Box } from '../../lib/motion/motion';
import { Bold, Italic, Code, Link2, Check, X } from '../../lib/icons/ui';

interface ToolProps {
  label: string;
  shortcut?: string;
  active?: boolean;
  onRun: () => void;
  children: ReactNode;
}

/** One icon in the pill. The label shows as a tooltip on hover (bencho dock). */
export function Tool({ label, shortcut, active, onRun, children }: ToolProps): ReactElement {
  return (
    <button
      type="button"
      className="sel-bar__btn"
      aria-label={label}
      aria-pressed={active}
      data-tooltip={label}
      data-tooltip-kbd={shortcut}
      data-tooltip-side="top"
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
 * the floating positioning; `onShape` tells it the bar holds something else now.
 */
export function SelectionBarTools({ editor, rewrite = false, onRewrite, onShape }: {
  editor: Editor;
  rewrite?: boolean;
  onRewrite: (open: boolean) => void;
  onShape?: () => void;
}): ReactElement {
  const [linking, setLinking] = useState<string | null>(null);
  const canRewrite = useWritingModel();
  const mac = isMac();
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'),
      code: e.isActive('code'), highlight: e.isActive('highlight'), link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
    }),
  });
  const chain = () => editor.chain().focus();
  const shape = rewrite && canRewrite ? 'rewrite' : linking != null ? 'link' : 'tools';
  useEffect(() => { onShape?.(); }, [shape, onShape]);

  if (rewrite && canRewrite) return <RewritePanel editor={editor} onClose={() => onRewrite(false)} />;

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
      <Tool label="Bold" shortcut={formatCombo('Mod+KeyB', mac)} active={s.bold} onRun={() => chain().toggleBold().run()}><Bold size={15} /></Tool>
      <Tool label="Italic" shortcut={formatCombo('Mod+KeyI', mac)} active={s.italic} onRun={() => chain().toggleItalic().run()}><Italic size={15} /></Tool>
      <Tool label="Strikethrough" shortcut={formatCombo('Mod+Shift+KeyS', mac)} active={s.strike} onRun={() => chain().toggleStrike().run()}><Strikethrough size={15} /></Tool>
      <Tool label="Code" shortcut={formatCombo('Mod+KeyE', mac)} active={s.code} onRun={() => chain().toggleCode().run()}><Code size={15} /></Tool>
      <Tool label="Highlight" shortcut={formatCombo('Mod+Shift+KeyH', mac)} active={s.highlight} onRun={() => chain().toggleHighlight().run()}><Highlighter size={15} /></Tool>
      <span className="sel-bar__sep" aria-hidden="true" />
      <Tool label="Link" active={s.link} onRun={() => setLinking(s.href)}><Link2 size={15} /></Tool>
      <Tool label="Link to object" shortcut="[[" onRun={() => linkSelectionToObject(editor)}><AtSign size={15} /></Tool>
      <span className="sel-bar__sep" aria-hidden="true" />
      {canRewrite && <Tool label="Rewrite" shortcut={formatCombo(REWRITE_COMBO, mac)} onRun={() => onRewrite(true)}><Sparkles size={15} /></Tool>}
      {/* Command mode: say how to change the selection ("make it shorter", "translate to English"). A phone's keyboard dictates. */}
      {!isPhone() && <Tool label="Edit by voice" shortcut={shortcutLabel('dictate')} onRun={() => editor.view.dom.dispatchEvent(new CustomEvent(DICTATE_EVENT, { bubbles: true }))}><AudioLines size={15} /></Tool>}
    </>
  );
}


export interface SelectionRange {
  from: number;
  to: number;
  /** On Rewrite: from its button, or straight with ⌘J. */
  rewrite?: boolean;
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

  const bar = useRef<HTMLDivElement>(null);
  /** The bar as it looked at the last press or key, halfway through a motion too: ⌘J is pressed in the note. */
  const before = useRef<Box | null>(null);
  /** Its motion, and the place at the end of it. */
  const growing = useRef<{ run: Animation; left: string; top: string } | null>(null);
  /** It holds something else, and is not placed for it yet. */
  const reshaped = useRef(false);
  const place = useCallback(() => {
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(BAR_KEY, 'updatePosition'));
  }, [editor]);

  const frame = useRef(0);
  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    growing.current?.run.cancel();
    growing.current = null;
  }, []);

  // The bar holds something else, of another size: it has a new place, and grows or shrinks into it from what it was.
  // Chip, tools, link and rewrite are one object that changes shape. The place is asked for in the frame that shows the
  // change: only by then does the menu know the placement of this form, and nothing older is still on its way.
  const reshape = useCallback(() => {
    stop();
    frame.current = requestAnimationFrame(() => { reshaped.current = true; place(); });
  }, [place, stop]);
  // Called by the menu each time it has placed the bar.
  const onPlaced = () => {
    const el = bar.current;
    if (!el) return;
    // It places itself again a moment after a click: on the way, that is for a size the bar is passing by.
    if (growing.current) {
      Object.assign(el.style, { left: growing.current.left, top: growing.current.top });
      return;
    }
    if (!reshaped.current) return;
    reshaped.current = false;
    const { left, top, width, height } = el.getBoundingClientRect();
    // With no chip yet (a right click on a word) it grows from its middle.
    const run = growFrom(el, before.current ?? { left: left + (width - height) / 2, top, width: height, height }, 'settle');
    if (!run) return;
    growing.current = { run, left: el.style.left, top: el.style.top };
    run.onfinish = () => { growing.current = null; place(); };
  };
  // Placed again once the menu knows the placement of this form: its own effect runs before this one. The chip sits at
  // the end of a new selection, so there is nothing for it to grow from.
  useEffect(() => {
    if (!open) stop();
    place();
  }, [open, place, stop]);
  useEffect(() => {
    const look = () => { before.current = bar.current?.isConnected ? bar.current.getBoundingClientRect() : null; };
    document.addEventListener('mousedown', look, true);
    document.addEventListener('keydown', look, true);
    return () => {
      document.removeEventListener('mousedown', look, true);
      document.removeEventListener('keydown', look, true);
    };
  }, []);

  // Not after a rewrite: the text it was open for is another one, and the bar is a chip again.
  const toRewrite = (rewrite: boolean) => {
    const { from, to } = editor.state.selection;
    if (from === openFor?.from && to === openFor.to) onOpen({ from, to, rewrite });
  };

  const shouldShow = ({ state }: { state: Editor['state'] }): boolean => {
    // A focus just before the note closes starts a 250ms timer that TipTap (3.35) never clears:
    // a closed note's bar is never placed again, the window may be gone by then.
    if (editor.isDestroyed) return false;
    const { selection } = state;
    if (selection.empty || !(selection instanceof TextSelection)) return false;
    return editor.isEditable && !editor.isActive('codeBlock');
  };

  // Anchor to the end of the selection, where the pointer was released: the chip sits
  // just after the last character, and the pill opens centred over that spot.
  // Called only while the bar is shown, which `shouldShow` refuses once the editor is gone.
  const selectionEnd = () => {
    const { left, top, bottom } = editor.view.coordsAtPos(editor.state.selection.to, -1);
    const rect = new DOMRect(left, top, 0, bottom - top);
    return { getBoundingClientRect: () => rect, getClientRects: () => [rect] };
  };

  return (
    <BubbleMenu ref={bar} editor={editor} pluginKey={BAR_KEY} shouldShow={shouldShow} getReferencedVirtualElement={selectionEnd}
      options={open ? { placement: 'top', offset: 8, flip: true, shift: { padding: 8 }, onUpdate: onPlaced } : { placement: 'top-start', offset: { mainAxis: -8, crossAxis: 3 }, flip: true, shift: { padding: 8 } }}
      className={open ? 'sel-bar sel-bar--open' : 'sel-bar'} role="toolbar" aria-label="Format selection">
      {open ? (
        <SelectionBarTools
          key={openFor.rewrite ? 'rewrite' : 'tools'}
          editor={editor}
          rewrite={openFor.rewrite}
          onRewrite={toRewrite}
          onShape={reshape}
        />
      ) : (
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
