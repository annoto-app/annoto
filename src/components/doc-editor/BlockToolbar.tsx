import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { Copy, Repeat2 } from 'lucide-react';
import { ArrowDown, ArrowUp, Trash2 } from '../../lib/icons/ui';
import { SLASH_ITEMS } from '../../lib/editor/slashItems';
import { activeBlock, deleteBlock, duplicateBlock, moveBlock, selectedBlock, type TopBlock } from '../../lib/editor/blockOps';
import { POPOVER_OFFSET_PX } from './suggestionMenu';

const TURN_INTO = ['paragraph', 'heading1', 'heading2', 'heading3', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'callout', 'toggle', 'codeBlock']
  .map((k) => SLASH_ITEMS.find((i) => i.key === k)!);

function Tool({ label, onRun, danger, children }: { label: string; onRun: (btn: HTMLElement) => void; danger?: boolean; children: ReactNode }): ReactElement {
  return (
    <button type="button" className={danger ? 'block-bar__btn block-bar__btn--danger' : 'block-bar__btn'} aria-label={label} data-tooltip={label}
      // mousedown keeps the editor focused and the block selected
      onMouseDown={(e) => { e.preventDefault(); onRun(e.currentTarget); }}>
      {children}
    </button>
  );
}

/** "Turn into" list, opened from the toolbar. */
function TurnIntoMenu({ editor, block, anchor, onClose }: { editor: Editor; block: TopBlock; anchor: DOMRect; onClose: () => void }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    const below = anchor.bottom + POPOVER_OFFSET_PX;
    const fitsBelow = below + h <= window.innerHeight - 8;
    el.style.top = `${fitsBelow ? below : Math.max(8, anchor.top - h - POPOVER_OFFSET_PX)}px`;
    el.dataset.side = fitsBelow ? 'bottom' : 'top'; // grows from the toolbar either way
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [anchor]);
  useEffect(() => {
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);

  const onKeyDown = (e: KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === 'Escape') { e.preventDefault(); onClose(); editor.commands.focus(); }
  };

  return createPortal(
    <div ref={ref} className="block-menu" role="menu" aria-label="Turn into" style={{ left: anchor.left + anchor.width / 2 }} onKeyDown={onKeyDown}>
      {TURN_INTO.map((item) => (
        <button key={item.key} type="button" role="menuitem" className="block-menu__item"
          onClick={() => {
            // The block's whole text, not a caret: a caret in a list turns only its first line.
            const { doc } = editor.state;
            const { from, to } = TextSelection.between(doc.resolve(block.pos), doc.resolve(block.pos + block.node.nodeSize));
            const chain = editor.chain().focus().setTextSelection({ from, to });
            // A list toggles to another list in place (nesting kept); anything else takes the
            // lines out of their list / quote first — Text and Quote can't apply inside a list item.
            // One chain, so one ⌘Z puts the block back.
            item.apply!(item.key.endsWith('List') ? chain : chain.clearNodes()).run();
            onClose();
          }}>
          {item.icon}<span>{item.label}</span>{item.hint && <kbd>{item.hint}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  );
}

/** Border beam (21st.dev hyperiux, "ocean"): a light that runs around the selected block's edge. CSS-only. */
function BorderBeam({ rect }: { rect: { left: number; top: number; width: number; height: number } }): ReactElement {
  return <div className="block-beam" aria-hidden="true" style={rect}><span className="block-beam__halo"><span /></span></div>;
}

/**
 * Block actions, microkit "preview hover toolbar" style. Esc selects the whole
 * block at the caret (see BlockKeymap): a border beam runs around the block
 * and the toolbar grows out of its bottom edge. Esc again, or moving the caret,
 * puts it away.
 */
export function BlockToolbar({ editor, container }: { editor: Editor; container: RefObject<HTMLElement | null> }): ReactElement | null {
  // The block the "Turn into" menu is open for — pinned, since focus moves into the menu.
  const [turn, setTurn] = useState<{ anchor: DOMRect; block: TopBlock } | null>(null);
  const selected = useEditorState({ editor, selector: ({ editor: e }) => activeBlock(e) });
  // The block highlight belongs to block mode only (a clicked card is node-selected too).
  // On the wrapper: ProseMirror rewrites its own element's class on every update.
  useEffect(() => { container.current?.classList.toggle('block-mode', selected != null); }, [container, selected]);
  // Re-render on every doc change so the bar follows its block.
  useEditorState({ editor, selector: ({ editor: e }) => e.state.doc });

  const block = turn?.block ?? selected;
  const wrap = container.current;
  if (!block || !wrap || !editor.isEditable) return null;
  const dom = editor.view.nodeDOM(block.pos);
  if (!(dom instanceof HTMLElement)) return null;
  const r = dom.getBoundingClientRect();
  const w = wrap.getBoundingClientRect();

  const dispatch = editor.view.dispatch;
  const canTurn = block.node.isTextblock || /List|blockquote/.test(block.node.type.name);
  // Actions keep the editor focused so ⌫ / ⌥↑↓ / ⌘D keep working on the block.
  const act = (fn: (btn: HTMLElement) => void) => (btn: HTMLElement) => { editor.view.focus(); fn(btn); };
  const current = () => selectedBlock(editor.state)?.pos ?? block.pos;

  return (
    <>
      <BorderBeam rect={{ left: r.left - w.left, top: r.top - w.top, width: r.width, height: r.height }} />
      <div className="block-bar" style={{ left: r.left - w.left + r.width / 2, top: r.bottom - w.top }} role="toolbar" aria-label="Block actions">
        {canTurn && (
          <Tool label="Turn into" onRun={act((btn) => setTurn({ anchor: btn.parentElement!.getBoundingClientRect(), block }))}><Repeat2 size={15} strokeWidth={1.8} /></Tool>
        )}
        <Tool label="Duplicate  ⌘D" onRun={act(() => duplicateBlock(editor.state, current(), dispatch))}><Copy size={15} strokeWidth={1.8} /></Tool>
        <Tool label="Move up  ⌥↑" onRun={act(() => moveBlock(editor.state, current(), -1, dispatch))}><ArrowUp size={15} strokeWidth={1.8} /></Tool>
        <Tool label="Move down  ⌥↓" onRun={act(() => moveBlock(editor.state, current(), 1, dispatch))}><ArrowDown size={15} strokeWidth={1.8} /></Tool>
        <Tool label="Delete  ⌫" danger onRun={act(() => deleteBlock(editor.state, current(), dispatch))}><Trash2 size={15} strokeWidth={1.8} /></Tool>
      </div>
      {turn && <TurnIntoMenu editor={editor} block={turn.block} anchor={turn.anchor} onClose={() => setTurn(null)} />}
    </>
  );
}
