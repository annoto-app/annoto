import { Fragment, useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { CalendarDays } from '../../lib/icons/ui';
import { DsIcon } from '../../lib/icons/DsIcon';
import type { DateItem } from './DateSuggestion';
import { shortDate } from '../../lib/date/day';

export interface DocDateMenuProps {
  results: DateItem[];
  activeIndex?: number;
  onPick: (item: DateItem) => void;
  /** A field above the list (the pill menu's). With it the menu stays open on no match. */
  search?: ReactNode;
  /** Id for the list, so a field can point at it (aria-controls). */
  listId?: string;
}

const isRepeat = (item: DateItem): boolean => Boolean(item.repeat || item.stop);

function Icon({ item }: { item: DateItem }): ReactElement {
  if (item.stop) return <DsIcon name="RepeatOff" />;
  return item.repeat ? <DsIcon name="Repeat" /> : <CalendarDays />;
}

/**
 * `!` date autocomplete list for the single-document editor. Lists matching
 * date candidates with a human label and the resolved day as muted metadata;
 * inside a to-do, repeat picks follow under their own heading.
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
  search,
  listId,
}: DocDateMenuProps): ReactElement | null {
  const list = useRef<HTMLUListElement>(null);
  // The list scrolls when the window is short: keep the row the arrows reached in view.
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, results]);
  if (results.length === 0 && !search) return null;

  return (
    <div className="wikilink-suggest doc-wiki-menu doc-date-menu">
      {search}
      {results.length === 0 ? <p className="doc-date-menu__empty">No date or repeat matches</p> : null}
      <ul ref={list} role="listbox" id={listId} aria-label="Date suggestions">
        {results.map((item, i) => {
          const heading = i === 0 || isRepeat(item) !== isRepeat(results[i - 1]);
          return (
            <Fragment key={`${item.date}-${item.label}-${item.repeat ?? ''}`}>
              {heading ? (
                <li role="presentation" aria-hidden="true" className="doc-wiki-menu__sec">
                  {isRepeat(item) ? 'Repeat' : 'Set date'}
                </li>
              ) : null}
              <li role="none">
                <button
                  type="button"
                  role="option"
                  id={listId ? `${listId}-${i}` : undefined}
                  aria-selected={i === activeIndex}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onPick(item);
                  }}
                >
                  <span className="doc-wiki-menu__ic doc-date-menu__ic" aria-hidden="true"><Icon item={item} /></span>
                  <span className="doc-wiki-menu__t">{item.label}</span>
                  <span className="doc-wiki-menu__ty">{item.stop ? `Keeps ${shortDate(item.date)}` : shortDate(item.date)}</span>
                  {i === activeIndex ? <kbd className="doc-wiki-menu__kbd">↵</kbd> : null}
                </button>
              </li>
            </Fragment>
          );
        })}
      </ul>
    </div>
  );
}
