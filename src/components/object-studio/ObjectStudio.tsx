import { useMemo, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { ObjectType } from '../../types/domain';
import { TypeEditor } from './TypeEditor';
import { ContextualCollections } from './ContextualCollections';
import { TemplateEditor } from './TemplateEditor';
import { TemplateDefaults } from './TemplateDefaults';
import { Button } from '../ui/Button';
import { SettingRow } from '../settings/SettingRow';
import { ChevronLeft, ChevronRight, Plus } from '../../lib/icons/ui';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';

const DRAFT_ID = '__draft__';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** '3 properties · 12 objects', and Built-in for the ones Annoto ships. */
function summary(t: ObjectType, objects: number): string {
  return [t.isBuiltin ? 'Built-in' : null, plural(t.properties.length, 'property', 'properties'), plural(objects, 'object', 'objects')]
    .filter(Boolean).join(' · ');
}

/** The type's glyph on its own tint, as the palette shows it. */
function TypeBadge({ type }: { type: ObjectType }) {
  const c = asTypeColor(type.color);
  return (
    <span className="type-badge" style={c ? { color: `var(--type-${c}-solid)`, background: `var(--type-${c}-soft)` } : undefined}>
      {resolveTypeIcon(type.icon)}
    </span>
  );
}

interface TypesStudioProps {
  /** Open on this type's page… */
  typeId?: string;
  /** …with this template selected. */
  templateId?: string;
}

/** Settings › Types: the types as settings rows; one opens on its own page (properties, templates, collections). */
export function TypesStudio({ typeId, templateId }: TypesStudioProps = {}) {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const createType = useWorkspaceSelector((s) => s.createType);
  const updateType = useWorkspaceSelector((s) => s.updateType);
  const deleteType = useWorkspaceSelector((s) => s.deleteType);
  const setTypeTemplates = useWorkspaceSelector((s) => s.setTypeTemplates);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const objects = useWorkspaceSelector((s) => s.objects);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of objects) m.set(o.typeId, (m.get(o.typeId) ?? 0) + 1);
    return m;
  }, [objects]);
  const [selectedId, setSelectedId] = useState<string | null>(typeId ?? null);
  const [draft, setDraft] = useState<ObjectType | null>(null);

  const selected: ObjectType | null =
    selectedId === DRAFT_ID ? draft : objectTypes.find((t) => t.id === selectedId) ?? null;

  function startNew() {
    setDraft({
      id: DRAFT_ID, name: 'New type', icon: 'box', color: null,
      isBuiltin: false, properties: [], createdAt: '', updatedAt: '',
    });
    setSelectedId(DRAFT_ID);
  }

  async function handleSave(patch: { name: string; icon: string | null; color: string | null; properties: ObjectType['properties'] }) {
    if (selectedId === DRAFT_ID) {
      const id = await createType({ name: patch.name, icon: patch.icon, color: patch.color });
      if (patch.properties.length) await updateType(id, { properties: patch.properties });
      setDraft(null);
      setSelectedId(id);
    } else if (selectedId) {
      await updateType(selectedId, patch);
    }
  }

  async function handleDelete() {
    if (selectedId && selectedId !== DRAFT_ID) {
      await deleteType(selectedId);
      setSelectedId(null);
    } else {
      setDraft(null);
      setSelectedId(null);
    }
  }

  if (selected) {
    return (
      <>
        <button type="button" className="settings__back" onClick={() => { setDraft(null); setSelectedId(null); }}>
          <ChevronLeft size={15} aria-hidden="true" />All types
        </button>
        <h2 className="settings__title settings__title--type">
          <TypeBadge type={selected} />{selected.name}
        </h2>
        <TypeEditor type={selected} objectTypes={objectTypes} onSave={handleSave} onDelete={handleDelete} />
        {selectedId !== DRAFT_ID && (
          <TemplateEditor
            key={selected.id}
            type={selected}
            isDaily={selected.id === dailyNoteTypeId}
            initialTemplateId={selected.id === typeId ? templateId : undefined}
            renderDefaults={(t, change) => <TemplateDefaults type={selected} template={t} onChange={change} />}
            onSave={(set) => void setTypeTemplates(selected.id, set)}
          />
        )}
        {selectedId !== DRAFT_ID && <ContextualCollections type={selected} />}
      </>
    );
  }

  return (
    <>
      <h2 className="settings__title">Types</h2>
      <p className="settings__text">The kinds of objects in your workspace. Each has its icon and color, its properties, its templates and the collections on its pages.</p>
      <ul className="setup-list" aria-label="Types">
        {objectTypes.map((t) => (
          <SettingRow key={t.id} lead={<TypeBadge type={t} />} leadSize="icon" name={t.name} about={summary(t, counts.get(t.id) ?? 0)}
            label={t.name} onClick={() => { setDraft(null); setSelectedId(t.id); }}>
            <ChevronRight size={16} className="setup-row__chev" aria-hidden="true" />
          </SettingRow>
        ))}
      </ul>
      <div className="settings__actions">
        <Button variant="ghost" size="sm" leadingIcon={<Plus size={14} />} onClick={startNew}>New type</Button>
      </div>
    </>
  );
}
