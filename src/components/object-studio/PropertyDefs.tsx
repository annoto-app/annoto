import { useRef, useState, type ReactElement } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { ObjectType, PropertyDef } from '../../types/domain';
import { newId } from '../../lib/db/ids';
import { Plus } from '../../lib/icons/ui';
import { showToast } from '../toast/toastStore';
import { ListMotion } from '../ui/ListMotion';
import { PropertyDefRow } from './PropertyDefRow';
import { movedTo, useDragOrder } from './useDragOrder';
import { useTypeEdits } from './useTypeEdits';

/** The properties every object of the type has, in the order they show on it. */
export function PropertyDefs({ type }: { type: ObjectType }): ReactElement {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const edits = useTypeEdits(type.id);
  const defs = type.properties;
  // A new property is saved once it has a name: a nameless one never reaches the objects.
  const [draft, setDraft] = useState<PropertyDef | null>(null);
  const adding = draft && !defs.some((d) => d.id === draft.id) ? draft : null;
  const add = useRef<HTMLButtonElement>(null);
  const order = useDragOrder(defs.map((d) => d.id), (id, to) => void edits.properties((all) => movedTo(all, (d) => d.id === id, to)), 'y');

  const change = (id: string, edit: (def: PropertyDef) => PropertyDef) =>
    void edits.properties((all) => all.map((d) => (d.id === id ? edit(d) : d)));

  function changeDraft(edit: (def: PropertyDef) => PropertyDef): void {
    if (!adding) return;
    const next = edit(adding);
    setDraft(next);
    if (!next.name) return;
    void edits.properties((all) => (all.some((d) => d.id === next.id) ? all.map((d) => (d.id === next.id ? next : d)) : [...all, next]))
      .then(() => setDraft((d) => (d?.id === next.id ? null : d)));
  }

  // The objects keep their values under the property's id, so Undo brings those back too.
  function remove(def: PropertyDef, index: number): void {
    void edits.properties((all) => all.filter((d) => d.id !== def.id)).then(() => add.current?.focus({ preventScroll: true }));
    showToast({
      key: 'property-remove',
      text: `Removed “${def.name}” from ${type.name}`,
      action: { label: 'Undo', run: () => void edits.properties((all) => (all.some((d) => d.id === def.id) ? all : all.toSpliced(index, 0, def))) },
    });
  }

  return (
    <section className="type-sec" aria-labelledby="type-properties">
      <h3 id="type-properties" className="settings__sub">Properties</h3>
      <ListMotion order={defs.map((d) => d.id).join()} />
      <ul className="setup-list" aria-label="Properties">
        {/* One list for both: a new property keeps its row once saved, so a menu opened from its name stays open. */}
        {(adding ? [...defs, adding] : defs).map((def, index) => (def === adding
          ? <PropertyDefRow key={def.id} def={def} objectTypes={objectTypes} onChange={changeDraft} onCancel={() => setDraft(null)} />
          : <PropertyDefRow key={def.id} def={def} objectTypes={objectTypes} onChange={(edit) => change(def.id, edit)}
              saved={{ index, count: defs.length, order, onRemove: () => remove(def, index) }} />))}
        <li className="add-row">
          <button ref={add} type="button" onClick={() => setDraft({ id: newId(), name: '', kind: 'text' })}><Plus size={15} aria-hidden="true" />Add property</button>
        </li>
      </ul>
    </section>
  );
}
