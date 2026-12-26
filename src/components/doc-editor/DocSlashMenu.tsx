import { useEffect, useState, type ReactElement } from 'react';
import { ChevronRight } from '../../lib/icons/ui';
import { isSlashGroup, type SlashEntry, type SlashItem } from '../../lib/editor/slashItems';
import { fitSubmenu } from './suggestionMenu';

export interface DocSlashMenuProps {
  query: string;
  /** Top-level entries (empty query) or flat search results. */
  items: SlashEntry[];
  /** Row highlighted by the keyboard (driven by the Suggestion plugin). */
  activeIndex?: number;
  /** Keyboard: highlighted row inside the open submenu of `activeIndex`; null = closed. */
  subIndex?: number | null;
  onSelect: (item: SlashItem) => void;
}

/**
 * Slash menu for the single-document editor — a short list in the spirit of
 * bencho's "Create menu": big rows, no captions. Groups (Heading, List, Block,
 * Template) open a submenu to the right on hover or →. Typing flattens
 * everything into one filtered list (see searchSlash).
 */
export function DocSlashMenu({ query, items, activeIndex = 0, subIndex = null, onSelect }: DocSlashMenuProps): ReactElement | null {
  const [hover, setHover] = useState<number | null>(null);
  const [subHover, setSubHover] = useState<number | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- clear mouse state when the list changes
  useEffect(() => { setHover(null); setSubHover(null); }, [query, items]);

  if (items.length === 0) {
    // A path or an address ("/etc/hosts") was never a search for a block: no word about it.
    if (/[/.]/.test(query)) return null;
    return <p className="slash-menu doc-slash-menu doc-slash-menu--none" role="status">No block matches “{query}”</p>;
  }
  const active = hover ?? activeIndex;
  const open = subIndex != null ? activeIndex : hover;

  return (
    <ul role="menu" className="slash-menu doc-slash-menu">
      {items.map((entry, i) => {
        const group = isSlashGroup(entry);
        return (
          <li key={entry.key} className="doc-slash-menu__li" onMouseLeave={() => group && setSubHover(null)}>
            <button
              type="button"
              role="menuitem"
              aria-selected={i === active}
              aria-haspopup={group ? 'menu' : undefined}
              aria-expanded={group ? open === i : undefined}
              onMouseEnter={() => setHover(i)}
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
                      aria-selected={j === (subHover ?? subIndex)}
                      onMouseEnter={() => setSubHover(j)}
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
