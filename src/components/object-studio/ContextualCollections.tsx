import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Plus } from '../../lib/icons/ui';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { FilterBuilder } from '../collection/builder/FilterBuilder';
import { ReadChips } from '../collection/builder/ReadChips';
import { useDeleteCollection } from '../collection/useDeleteCollection';
import { propRegistry } from '../../lib/collections/registry';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { MoreMenu } from '../ui/MoreMenu';
import { SettingRow } from '../settings/SettingRow';
import type { ObjectType } from '../../types/domain';
import type { CollectionDef, Group, SourceDef } from '../../lib/collections/types';

interface Props {
  type: ObjectType;
}

/**
 * A type page's contextual (owner-scoped) collections. These run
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
    <section className="type-sec" aria-labelledby="type-collections">
      <h3 id="type-collections" className="settings__sub">Collections</h3>
      <p className="type-sec__hint">Lists that show on every {type.name}, such as what links to it.</p>
      <ul className="setup-list" aria-label="Collections">
        {list.map((def) => {
          const open = editingId === def.id;
          return (
            <SettingRow key={def.id} name={def.name}
              about={def.filter.rules.length ? <ReadChips node={def.filter} reg={propRegistry(def.source, objectTypes)} /> : null}
              extra={open ? (
                <div className="setup-row__more">
                  <Input size="sm" aria-label="Collection name" autoFocus value={def.name} onChange={(e) => setName(def.id, e.target.value)} />
                  <FilterBuilder
                    source={def.source}
                    filter={def.filter}
                    objectTypes={objectTypes}
                    selfEnabled
                    onSource={(s) => setSource(def.id, s)}
                    onFilter={(updater) => setFilter(def.id, updater)}
                  />
                </div>
              ) : null}>
              <Button variant="ghost" size="sm" aria-expanded={open} aria-label={open ? `Done with ${def.name}` : `Edit ${def.name}`} onClick={() => setEditingId(open ? null : def.id)}>
                {open ? 'Done' : 'Edit'}
              </Button>
              <MoreMenu size="sm" label={`More for ${def.name}`} items={[{ id: 'delete', label: 'Delete collection', icon: <Trash2 />, danger: true, onSelect: () => void remove(def.id) }]} />
            </SettingRow>
          );
        })}
        <li className="add-row">
          <button type="button" onClick={() => void addNew()}><Plus size={15} aria-hidden="true" />Add collection</button>
        </li>
      </ul>
    </section>
  );
}
