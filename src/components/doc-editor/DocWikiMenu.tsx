import { type CSSProperties, type ReactElement } from 'react';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import { objectLabel } from '../../lib/objectLabel';
import { Kbd } from '../ui/Kbd';

export interface DocWikiMenuProps {
  query: string;
  /** Text typed after `|` (`[[Title|alias`): the link will show it instead of the title. */
  alias?: string | null;
  results: AnnotoObject[];
  /** Types offered as "create as…" rows when nothing matches. Page first. */
  types: ObjectType[];
  /** Every workspace type — looked up to tint result rows. */
  allTypes?: ObjectType[];
  activeIndex?: number;
  onPick: (object: AnnotoObject) => void;
  onCreate: (title: string, typeId: string) => void;
}

/** Type-tinted icon chip (same treatment as the search palette rows). */
function TypeChip({ type }: { type: ObjectType | undefined }): ReactElement {
  const c = asTypeColor(type?.color);
  const style = c ? ({ color: `var(--type-${c}-solid)`, background: `var(--type-${c}-soft)` } as CSSProperties) : undefined;
  return <span className="doc-wiki-menu__ic" style={style} aria-hidden="true">{resolveTypeIcon(type?.icon)}</span>;
}

/**
 * `[[` / `@` autocomplete list for the single-document editor. Lists matching
 * objects; with no match it offers one "create" row per type so a new object can
 * be born as a Project or Person, not only a Page. Used by
 * {@link createWikiLinkSuggestion} via a ReactRenderer; selection happens on
 * mousedown (so the editor keeps focus) or via the Suggestion onKeyDown.
 *
 * `activeIndex` walks whichever list is on screen — results when there are any,
 * otherwise the create rows.
 */
export function DocWikiMenu({ query, alias, results, types, allTypes = [], activeIndex = 0, onPick, onCreate }: DocWikiMenuProps): ReactElement | null {
  const trimmed = query.trim();
  const createTypes = results.length === 0 && trimmed.length > 0 ? types : [];
  if (results.length === 0 && createTypes.length === 0) return null;
  const typeOf = (o: AnnotoObject) => allTypes.find((t) => t.id === o.typeId);

  return (
    <div className="wikilink-suggest doc-wiki-menu">
      {alias ? (
        <div className="doc-wiki-menu__sec">
          Shown as <span className="doc-wiki-menu__q">{alias}</span>
        </div>
      ) : null}
      {createTypes.length > 0 && (
        <div className="doc-wiki-menu__sec" aria-hidden="true">
          Create <span className="doc-wiki-menu__q">{trimmed}</span> as
        </div>
      )}
      <ul role="menu">
        {results.map((o, i) => {
          const t = typeOf(o);
          return (
            <li key={o.id}>
              <button
                type="button"
                role="menuitem"
                aria-selected={i === activeIndex}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onPick(o);
                }}
              >
                <TypeChip type={t} />
                <span className="doc-wiki-menu__t">{objectLabel(o.title)}</span>
                {t ? <span className="doc-wiki-menu__ty">{t.name}</span> : null}
              </button>
            </li>
          );
        })}
        {createTypes.map((t, i) => (
          <li key={t.id}>
            <button
              type="button"
              role="menuitem"
              aria-label={`Create ${t.name} "${trimmed}"`}
              aria-selected={i === activeIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                onCreate(trimmed, t.id);
              }}
            >
              <TypeChip type={t} />
              <span className="doc-wiki-menu__t">{t.name}</span>
              {i === activeIndex ? <Kbd>↵</Kbd> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
