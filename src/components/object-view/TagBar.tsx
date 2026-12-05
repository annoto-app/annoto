import { useRef, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useObjectViewData } from '../../stores/ViewDataContext';
import { useNav } from '../../stores/NavContext';
import { Tag } from '../ui/Tag';
import { Input } from '../ui/Input';
import { asTypeColor } from '../../lib/typeColor';
import { Plus } from '../../lib/icons/ui';
import { TagSuggestMenu } from '../tag/TagSuggestMenu';
import { useTagRows } from '../tag/useTagRows';
import { tagOptionId, tagQuery, type TagRow } from '../../lib/tags/suggest';

const LIST_ID = 'tag-bar-suggest';

export function TagBar() {
  const { objectId, objectTags } = useObjectViewData();
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const addTag = useWorkspaceSelector((s) => s.addTag);
  const removeTag = useWorkspaceSelector((s) => s.removeTag);
  const suggest = useTagRows(objectId);
  const { openTarget } = useNav();
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  // -1: no row chosen. Typing chooses the first; until then Enter only closes the field.
  const [active, setActive] = useState(-1);
  // Set once the field is done: a blur that fires as it unmounts must not add the stale draft after a pick.
  const done = useRef(false);

  // Tint chips with the tag's own color when set; fall back to the host
  // object's type color so the bar reads as part of the object.
  const host = objects.find((o) => o.id === objectId) ?? null;
  const type = host ? objectTypes.find((t) => t.id === host.typeId) : undefined;
  const chipColor = asTypeColor(type?.color);
  const rows = adding ? suggest(draft) : [];

  function close() {
    done.current = true;
    setDraft('');
    setActive(-1);
    setAdding(false);
  }

  function add(name: string) {
    const v = tagQuery(name);
    if (v && objectId) void addTag(objectId, v);
    close();
  }

  const pick = (row: TagRow) => add(row.kind === 'tag' ? row.tag.name : row.name);

  return (
    <div className="tag-bar">
      {objectTags.map((t) => (
        <Tag
          key={t.id}
          label={t.name}
          color={asTypeColor(t.color) ?? chipColor}
          onClick={() => openTarget({ kind: 'tag', tagId: t.id })}
          onRemove={() => objectId && void removeTag(objectId, t.id)}
        />
      ))}
      {adding ? (
        <span className="tag-bar__field">
          <Input
            size="sm"
            role="combobox"
            aria-label="Add tag"
            aria-expanded={rows.length > 0}
            aria-controls={LIST_ID}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 && rows[active] ? tagOptionId(LIST_ID, active) : undefined}
            placeholder="Tag name"
            autoFocus
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setActive(e.target.value.trim() ? 0 : -1);
            }}
            onBlur={() => {
              if (!done.current) add(draft);
            }}
            onKeyDown={(e) => {
              if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length > 0) {
                e.preventDefault();
                const step = e.key === 'ArrowDown' ? 1 : -1;
                setActive((i) => (i < 0 ? (step > 0 ? 0 : rows.length - 1) : (i + step + rows.length) % rows.length));
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                if (active >= 0 && rows[active]) pick(rows[active]);
                else add(draft);
              }
              if (e.key === 'Escape') close();
            }}
          />
          <TagSuggestMenu id={LIST_ID} rows={rows} activeIndex={active} onPick={pick} />
        </span>
      ) : (
        <button
          type="button"
          className="tag-bar__add"
          onClick={() => {
            done.current = false;
            setAdding(true);
          }}
        >
          <Plus size={14} aria-hidden="true" /> Add tag
        </button>
      )}
    </div>
  );
}
