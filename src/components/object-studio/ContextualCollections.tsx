import { Plus } from '../../lib/icons/ui';
import { useEffect, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { FilterBuilder } from '../collection/builder/FilterBuilder';
import { ReadChips } from '../collection/builder/ReadChips';
import { useDeleteCollection } from '../collection/useDeleteCollection';
import { propRegistry } from '../../lib/collections/registry';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import type { ObjectType } from '../../types/domain';
import type { CollectionDef, Group, SourceDef } from '../../lib/collections/types';

interface Props {
  type: ObjectType;
}

/**
 * Object-studio panel for a type's contextual (owner-scoped) collections. These run
 * on the F1 engine with `$self` bound to the host object (see getContextualSections),
 * so authoring is just owner-scoped collection_defs edited via the F4 FilterBuilder —
 * the "This object" / "Its title" value affordance comes from `selfEnabled`.
 */
export function ContextualCollections({ type }: Props) {
  const getContextualDefs = useWorkspaceSelector((s) => s.getContextualDefs);
  const createCollectionDef = useWorkspaceSelector((s) => s.createCollectionDef);
  const updateCollectionDef = useWorkspaceSelector((s) => s.updateCollectionDef);
  const deleteCollection = useDeleteCollection();
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);

  const [list, setList] = useState<CollectionDef[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void getContextualDefs(type.id).then((d) => {
      if (live) setList(d);
    });
    return () => {
      live = false;
    };
  }, [getContextualDefs, type.id]);

  async function refresh() {
    setList(await getContextualDefs(type.id));
  }

  async function addNew() {
    const id = await createCollectionDef('New collection', type.id);
    if (!id) return; // guard caught a failure (store.error is set)
    await refresh();
    setEditingId(id);
  }

  async function remove(id: string) {
    await deleteCollection(id, () => void refresh());
    if (editingId === id) setEditingId(null);
    await refresh();
  }

  // Edit a def in the local list AND persist the changed field. The persist runs
  // outside the (pure) setState updater; `list` is read render-fresh since each
  // edit is a discrete user action that re-renders before the next one.
  function setName(id: string, name: string) {
    setList((prev) => prev.map((d) => (d.id === id ? { ...d, name } : d)));
    void updateCollectionDef(id, { name });
  }
  function setSource(id: string, source: SourceDef) {
    setList((prev) => prev.map((d) => (d.id === id ? { ...d, source } : d)));
    void updateCollectionDef(id, { source });
  }
  function setFilter(id: string, updater: (t: Group) => Group) {
    const cur = list.find((d) => d.id === id); // render-fresh: one builder edit per render
    if (!cur) return;
    const filter = updater(cur.filter);
    setList((prev) => prev.map((d) => (d.id === id ? { ...d, filter } : d)));
    void updateCollectionDef(id, { filter }); // persist outside the (pure) updater
  }

  return (
    <section className="contextual-collections" aria-label="Contextual collections">
      <h3>Contextual collections</h3>
      <ul>
        {list.map((def) => {
          const reg = propRegistry(def.source, objectTypes);
          const open = editingId === def.id;
          return (
            <li key={def.id} className="contextual-collections__item">
              <div className="contextual-collections__row">
                <span className="contextual-collections__summary">
                  <strong>{def.name}</strong>{' '}
                  <ReadChips node={def.filter} reg={reg} />
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditingId(open ? null : def.id)}
                  aria-expanded={open}
                >
                  {open ? 'Done' : 'Edit'}
                </Button>
                <Button variant="ghost" size="sm" className="type-editor__delete" onClick={() => void remove(def.id)}>
                  Delete
                </Button>
              </div>
              {open && (
                <div className="contextual-collections__edit">
                  <Input
                    aria-label="Collection name"
                    value={def.name}
                    onChange={(e) => setName(def.id, e.target.value)}
                  />
                  <FilterBuilder
                    source={def.source}
                    filter={def.filter}
                    objectTypes={objectTypes}
                    selfEnabled
                    onSource={(s) => setSource(def.id, s)}
                    onFilter={(updater) => setFilter(def.id, updater)}
                  />
                </div>
              )}
            </li>
          );
        })}
        {list.length === 0 && <li className="muted">No contextual collections yet</li>}
      </ul>
      <Button variant="ghost" size="sm" leadingIcon={<Plus size={14} />} onClick={() => void addNew()}>
        New contextual collection
      </Button>
    </section>
  );
}
