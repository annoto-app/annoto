import { useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useObjectViewData } from '../../stores/ViewDataContext';
import { useNav } from '../../stores/NavContext';
import { Tag } from '../ui/Tag';
import { asTypeColor } from '../../lib/typeColor';
import { Plus } from '../../lib/icons/ui';

export function TagBar() {
  const { objectId, objectTags } = useObjectViewData();
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const addTag = useWorkspaceSelector((s) => s.addTag);
  const removeTag = useWorkspaceSelector((s) => s.removeTag);
  const { openTarget } = useNav();
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);

  // Tint chips with the tag's own color when set; fall back to the host
  // object's type color so the bar reads as part of the object.
  const active = objects.find((o) => o.id === objectId) ?? null;
  const type = active ? objectTypes.find((t) => t.id === active.typeId) : undefined;
  const chipColor = asTypeColor(type?.color);

  function commit() {
    const v = draft.trim();
    if (v && objectId) void addTag(objectId, v);
    setDraft('');
    setAdding(false);
  }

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
        <input
          className="tag-bar__input"
          aria-label="Add tag"
          placeholder="tag…"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
            if (e.key === 'Escape') {
              setDraft('');
              setAdding(false);
            }
          }}
        />
      ) : (
        <button type="button" className="tag-bar__add" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden="true" /> Add tag
        </button>
      )}
    </div>
  );
}
