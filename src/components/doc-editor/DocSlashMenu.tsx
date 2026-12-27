import { useEffect, useState, type ReactElement } from 'react';
import { ChevronRight } from '../../lib/icons/ui';
import { isSlashGroup, type SlashEntry, type SlashItem } from '../../lib/editor/slashItems';
import { fitSubmenu } from './suggestionMenu';
import { useMenuPointer } from './useMenuPointer';

export interface DocSlashMenuProps {
  query: string;
  /** Top-level entries (empty query) or flat search results. */
  items: SlashEntry[];
  /** Row highlighted by the keyboard (driven by the Suggestion plugin). */
  activeIndex?: number;
  /** Keyboard: highlighted row inside the open submenu of `activeIndex`; null = closed. */
  subIndex?: number | null;
  onSelect: (item: SlashItem) => void;
  /** The pointer's row, and its row in the submenu: the keyboard goes on from there, and Enter picks it. */
  onPoint?: (index: number, subIndex: number | null) => void;
}

/**
 * Slash menu for the single-document editor — a short list in the spirit of
 * bencho's "Create menu": big rows, no captions. Groups (Heading, List, Block,
 * Template) open a submenu to the right on hover or →. Typing flattens
 * everything into one filtered list (see searchSlash).
 */
export function DocSlashMenu({ query, items, activeIndex = 0, subIndex = null, onSelect, onPoint }: DocSlashMenuProps): ReactElement | null {
  // Where the pointer is, until the keyboard moves somewhere else: one row is lit, whichever moved last.
  const [pointed, setPointed] = useState<{ index: number; sub: number | null } | null>(null);
  const keys = `${activeIndex}:${subIndex}`;
  const [seen, setSeen] = useState(keys);
  if (seen !== keys) {
    setSeen(keys);
    if (pointed && (pointed.index !== activeIndex || pointed.sub !== subIndex)) setPointed(null);
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect -- clear mouse state when the list changes
  useEffect(() => { setPointed(null); }, [query, items]);
  const point = (index: number, sub: number | null) => {
    setPointed({ index, sub });
    onPoint?.(index, sub);
  };
  const pointer = useMenuPointer((index) => point(index, null));

  if (items.length === 0) {
    // A path or an address ("/etc/hosts") was never a search for a block: no word about it.
    if (/[/.]/.test(query)) return null;
    return <p className="slash-menu doc-slash-menu doc-slash-menu--none" role="status">No block matches “{query}”</p>;
  }
  const active = pointed?.index ?? activeIndex;
  const open = subIndex != null ? activeIndex : pointed?.index ?? null;
  const subActive = pointed ? pointed.sub : subIndex;

  return (
    <ul role="menu" className="slash-menu doc-slash-menu" onMouseMove={pointer.track}>
      {items.map((entry, i) => {
        const group = isSlashGroup(entry);
        return (
          <li key={entry.key} className="doc-slash-menu__li" onMouseLeave={() => { if (group && pointed?.sub != null) point(i, null); }}>
            <button
              type="button"
              role="menuitem"
              aria-selected={i === active}
              aria-haspopup={group ? 'menu' : undefined}
              aria-expanded={group ? open === i : undefined}
              // Moves, not enters: a menu that opens under a pointer at rest is not pointed at.
              onMouseMove={(e) => { if (pointed?.index === i && pointed.sub === null) pointer.stop(); else pointer.over(i, open, e); }}
              onMouseDown={(e) => {
                // mousedown (not click) so selection happens before the editor blurs.
                e.preventDefault();
                if (!group) onSelect(entry);
              }}
            >
              <span className="doc-slash-menu__ic" aria-hidden="true">{entry.icon}</span>
              <span className="doc-slash-menu__n">{entry.label}</span>
              {/* Where it lives (search results only), and what to type to make it without the menu. */}
              {!group && entry.crumb && !entry.label.includes(entry.crumb) && <span className="doc-slash-menu__crumb">{entry.crumb}</span>}
              {!group && entry.hint && <kbd className="doc-slash-menu__k">{entry.hint}</kbd>}
              {group && <ChevronRight className="doc-slash-menu__chev" size={14} aria-hidden="true" />}
            </button>
            {group && open === i && (
              <ul ref={fitSubmenu} role="menu" aria-label={entry.label} className="slash-menu doc-slash-menu doc-slash-menu--sub">
                {entry.children.map((child, j) => (
                  <li key={child.key}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-selected={j === subActive}
                      onMouseMove={() => { pointer.stop(); if (pointed?.index !== i || pointed.sub !== j) point(i, j); }}
                      onMouseDown={(e) => { e.preventDefault(); onSelect(child); }}
                    >
                      <span className="doc-slash-menu__ic" aria-hidden="true">{child.icon}</span>
                      <span className="doc-slash-menu__n">{child.label}</span>
                      {child.hint && <kbd className="doc-slash-menu__k">{child.hint}</kbd>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
