import { type ReactElement } from 'react';
import { Hash, Plus } from '../../lib/icons/ui';
import { tagOptionId, type TagRow } from '../../lib/tags/suggest';
import { Kbd } from '../ui/Kbd';

export interface TagSuggestMenuProps {
  rows: TagRow[];
  activeIndex: number;
  onPick: (row: TagRow) => void;
  /** Id of the list, and the prefix of its options' ids (the tag field points aria-activedescendant at them). */
  id?: string;
}

/**
 * Tag autocomplete list (#12), shared by the editor's `#` menu and the tag field: existing tags with how many
 * objects use each, then "Create tag". Same row anatomy as the `[[` menu. A row is picked on mousedown, so the
 * editor or the field keeps focus.
 */
export function TagSuggestMenu({ rows, activeIndex, onPick, id = 'tag-suggest' }: TagSuggestMenuProps): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <div className="wikilink-suggest doc-wiki-menu tag-suggest">
      <ul role="listbox" id={id} aria-label="Tags">
        {rows.map((row, i) => (
          <li key={row.kind === 'tag' ? row.tag.id : 'create'} role="none">
            <button
              type="button"
              role="option"
              id={tagOptionId(id, i)}
              tabIndex={-1}
              aria-selected={i === activeIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(row);
              }}
            >
              <span className="doc-wiki-menu__ic" aria-hidden="true">{row.kind === 'tag' ? <Hash /> : <Plus />}</span>
              {row.kind === 'tag' ? (
                <>
                  <span className="doc-wiki-menu__t">{row.tag.name}</span>
                  <span className="doc-wiki-menu__ty tag-suggest__uses" aria-label={`${row.uses} objects`}>{row.uses}</span>
                </>
              ) : (
                <span className="doc-wiki-menu__t">
                  Create tag <span className="doc-wiki-menu__q">{row.name}</span>
                </span>
              )}
              {i === activeIndex ? <Kbd>↵</Kbd> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
