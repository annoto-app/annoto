import { useEffect, useState } from 'react';
import type { ObjectType, PropertyDef } from '../../types/domain';
import { PropertyDefRow } from './PropertyDefRow';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { IconButton } from '../ui/IconButton';
import { ChevronUp, ChevronDown, Plus } from '../../lib/icons/ui';
import { IconPicks, ColorSwatches } from '../ui/AppearancePickers';

interface Props {
  type: ObjectType;
  objectTypes: ObjectType[];
  onSave: (patch: { name: string; icon: string | null; color: string | null; properties: PropertyDef[] }) => void;
  onDelete: () => void;
}

function makePropId(): string {
  return crypto.randomUUID();
}

export function TypeEditor({ type, objectTypes, onSave, onDelete }: Props) {
  const [name, setName] = useState(type.name);
  const [icon, setIcon] = useState(type.icon ?? '');
  const [color, setColor] = useState(type.color ?? '');
  const [props, setProps] = useState<PropertyDef[]>(type.properties);

  // Re-seed only when a DIFFERENT type is selected — the template autosave
  // refreshes `type` and must not wipe an unsaved name/icon edit.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seed the form when a different type is selected
    setName(type.name);
    setIcon(type.icon ?? '');
    setColor(type.color ?? '');
    setProps(type.properties);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on identity, see above
  }, [type.id]);

  if (type.isBuiltin) {
    return (
      <div className="type-editor">
        <p className="settings__text">Built-in: its name, icon and properties are fixed. Its templates and collections are yours to change.</p>
      </div>
    );
  }

  function updateProp(index: number, def: PropertyDef) {
    setProps((cur) => cur.map((p, i) => (i === index ? def : p)));
  }
  function removeProp(index: number) {
    setProps((cur) => cur.filter((_, i) => i !== index));
  }
  function addProp() {
    setProps((cur) => [...cur, { id: makePropId(), name: '', kind: 'text' }]);
  }
  function move(index: number, delta: number) {
    setProps((cur) => {
      const next = [...cur];
      const j = index + delta;
      if (j < 0 || j >= next.length) return cur;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  }

  return (
    <div className="type-editor">
      <div className="type-editor__grid">
        <label className="type-editor__lbl" htmlFor="type-editor-name">Name</label>
        <Input size="sm" id="type-editor-name" aria-label="Type name" value={name} onChange={(e) => setName(e.target.value)} />

        <span className="type-editor__lbl">Icon</span>
        <IconPicks value={icon} onChange={setIcon} />

        <span className="type-editor__lbl">Color</span>
        <ColorSwatches value={color} onChange={setColor} />
      </div>

      <h4 className="type-editor__h">Properties</h4>
      <div className="property-defs">
        {props.map((p, i) => (
          <div key={p.id} className="property-def-line">
            <span className="property-def-line__move">
              <IconButton label="Move up" size="sm" disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={14} /></IconButton>
              <IconButton label="Move down" size="sm" disabled={i === props.length - 1} onClick={() => move(i, 1)}><ChevronDown size={14} /></IconButton>
            </span>
            <PropertyDefRow def={p} onChange={(d) => updateProp(i, d)} onRemove={() => removeProp(i)} objectTypes={objectTypes} />
          </div>
        ))}
        <Button variant="ghost" size="sm" leadingIcon={<Plus size={14} />} onClick={addProp}>Add property</Button>
      </div>

      <div className="type-editor-actions">
        <Button
          variant="primary"
          onClick={() => onSave({ name, icon: icon || null, color: color || null, properties: props })}
        >
          Save
        </Button>
        {/* destructive, so quiet and out of the way: not a red slab beside Save */}
        <Button variant="ghost" className="type-editor__delete" onClick={onDelete}>Delete type</Button>
      </div>
    </div>
  );
}
