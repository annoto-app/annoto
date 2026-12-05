import { useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { ObjectTemplate, ObjectType } from '../../types/domain';
import { getValue, setValueInMap } from '../../lib/types/propertyValues';
import { asTypeColor } from '../../lib/typeColor';
import { Plus } from '../../lib/icons/ui';
import { PropertyValueRow } from '../object-view/PropertyValueRow';
import { Tag } from '../ui/Tag';
import { Input } from '../ui/Input';

interface Props {
  type: ObjectType;
  template: ObjectTemplate;
  /** Saves a patch of the template (TemplateEditor's update). */
  onChange: (patch: Partial<ObjectTemplate>) => void;
}

/** What a new object made from `template` starts with besides its text: property values and tags. */
export function TemplateDefaults({ type, template, onChange }: Props) {
  const tags = useWorkspaceSelector((s) => s.tags);
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const searchObjects = useWorkspaceSelector((s) => s.searchObjects);
  const ensureTag = useWorkspaceSelector((s) => s.ensureTag);
  const [draft, setDraft] = useState<string | null>(null);

  const tagIds = template.tagIds ?? [];
  // A tag deleted since stays in the template but is skipped on create: show only live ones.
  const chosen = tagIds.flatMap((id) => tags.filter((t) => t.id === id));

  async function commitTag(): Promise<void> {
    const name = (draft ?? '').trim();
    setDraft(null);
    if (!name) return;
    const tag = await ensureTag(name);
    if (tag && !tagIds.includes(tag.id)) onChange({ tagIds: [...tagIds, tag.id] });
  }

  return (
    <section className="template-defaults" aria-label="New objects start with">
      <span className="template-editor__lbl">Starts with</span>
      {type.properties.length > 0 && (
        <div className="property-panel">
          {type.properties.map((def) => (
            <PropertyValueRow
              key={def.id}
              def={def}
              value={getValue(template.properties ?? null, def.id)}
              onSetValue={(defId, value) => onChange({ properties: setValueInMap(template.properties ?? null, defId, value) })}
              objects={objects}
              objectTypes={objectTypes}
              searchObjects={searchObjects}
            />
          ))}
        </div>
      )}
      <div className="tag-bar">
        {chosen.map((t) => (
          <Tag key={t.id} label={t.name} color={asTypeColor(t.color) ?? asTypeColor(type.color)} removeLabel={`Remove tag ${t.name}`}
            onRemove={() => onChange({ tagIds: tagIds.filter((id) => id !== t.id) })} />
        ))}
        {draft !== null ? (
          <Input
            size="sm"
            aria-label="Add tag"
            placeholder="Tag name"
            list="template-tag-names"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commitTag()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); void commitTag(); }
              if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); }
            }}
          />
        ) : (
          <button type="button" className="tag-bar__add" onClick={() => setDraft('')}>
            <Plus size={14} aria-hidden="true" /> Add tag
          </button>
        )}
        <datalist id="template-tag-names">
          {tags.filter((t) => !tagIds.includes(t.id)).map((t) => <option key={t.id} value={t.name} />)}
        </datalist>
      </div>
    </section>
  );
}
