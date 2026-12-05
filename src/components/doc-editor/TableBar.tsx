import { useEffect, useState, type ReactElement, type RefObject } from 'react';
import type { Editor } from '@tiptap/core';
import { findParentNode } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { MoreMenu, type MoreMenuItem } from '../ui/MoreMenu';
import { TABLE_SLASH_ITEMS } from '../../lib/editor/slashItems';

const byKey = (key: string) => TABLE_SLASH_ITEMS.find((i) => i.key === key)!;
const ROW_BELOW = byKey('table:rowBelow');
const COLUMN_RIGHT = byKey('table:colRight');

/** Where the table holding the caret starts; null outside tables and while a whole block is selected (the block bar's). */
function tableAt(editor: Editor): number | null {
  const { selection } = editor.state;
  if (selection instanceof NodeSelection) return null;
  return findParentNode((n) => n.type.name === 'table')(selection)?.pos ?? null;
}

/**
 * The bar under the table holding the caret, at its right end (clear of where the next line starts): a row
 * below, a column to the right, and a menu with every table action (also in the slash menu there, with their
 * shortcuts). Same pill as the block bar.
 */
export function TableBar({ editor, container }: { editor: Editor; container: RefObject<HTMLElement | null> }): ReactElement | null {
  const pos = useEditorState({ editor, selector: ({ editor: e }) => tableAt(e) });
  // Not before the note is first focused: a note opening on a table has its caret there already. Not tied to focus
  // after that: the bar's own menu takes it.
  const [armed, setArmed] = useState(editor.isFocused);
  useEffect(() => {
    const arm = () => setArmed(true);
    editor.on('focus', arm);
    return () => { editor.off('focus', arm); };
  }, [editor]);
  // Re-render on every doc change so the bar follows its table as it grows.
  useEditorState({ editor, selector: ({ editor: e }) => e.state.doc });

  const wrap = container.current;
  if (!armed || pos === null || !wrap || !editor.isEditable) return null;
  const dom = editor.view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return null;
  const r = dom.getBoundingClientRect();
  const w = wrap.getBoundingClientRect();

  const items: MoreMenuItem[] = TABLE_SLASH_ITEMS.map((item) => ({
    id: item.key,
    label: item.label,
    icon: item.icon,
    hint: item.hint,
    separated: item.key === 'table:header' || item.key === 'table:deleteRow',
    danger: item.key === 'table:delete',
    onSelect: () => item.run(editor),
  }));

  return (
    <div className="block-bar table-bar" style={{ left: r.right - w.left, top: r.bottom - w.top }} role="toolbar" aria-label="Table actions">
      {[ROW_BELOW, COLUMN_RIGHT].map((item) => (
        <button key={item.key} type="button" className="block-bar__btn" aria-label={item.label} data-tooltip={item.label} data-tooltip-kbd={item.hint}
          // mousedown keeps the caret in its cell
          onMouseDown={(e) => { e.preventDefault(); item.run(editor); }}>
          {item.icon}
        </button>
      ))}
      <MoreMenu items={items} label="Table options" />
    </div>
  );
}
