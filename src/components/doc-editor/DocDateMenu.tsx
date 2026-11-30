import { type ReactElement } from 'react';
import { CalendarDays } from '../../lib/icons/ui';
import type { DateItem } from './DateSuggestion';
import { shortDate } from '../../lib/date/day';

export interface DocDateMenuProps {
  results: DateItem[];
  activeIndex?: number;
  onPick: (item: DateItem) => void;
}

/**
 * `!` date autocomplete list for the single-document editor. Lists matching
 * date candidates with a human label and the resolved day as muted metadata.
 * Used by {@link createDateSuggestion} via a ReactRenderer; selection happens on
 * mousedown (so the editor keeps focus) or via the Suggestion onKeyDown.
 *
 * Same row anatomy as {@link DocWikiMenu} (chip · label · meta · ↵), but uses
 * listbox/option roles (aria-selected is only valid on option — menuitem takes
 * aria-current; the sibling menus carry that legacy pattern, tracked follow-up).
 */
export function DocDateMenu({
  results,
  activeIndex = 0,
  onPick,
}: DocDateMenuProps): ReactElement | null {
  if (results.length === 0) return null;

  return (
    <div className="wikilink-suggest doc-wiki-menu doc-date-menu">
      <div className="doc-wiki-menu__sec" aria-hidden="true">Set date</div>
      <ul role="listbox" aria-label="Date suggestions">
        {results.map((item, i) => (
          <li key={`${item.date}-${item.label}`} role="none">
            <button
              type="button"
              role="option"
              aria-selected={i === activeIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(item);
              }}
            >
              <span className="doc-wiki-menu__ic doc-date-menu__ic" aria-hidden="true"><CalendarDays /></span>
              <span className="doc-wiki-menu__t">{item.label}</span>
              <span className="doc-wiki-menu__ty">{shortDate(item.date)}</span>
              {i === activeIndex ? <kbd className="doc-wiki-menu__kbd">↵</kbd> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
