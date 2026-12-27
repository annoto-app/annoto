import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { AnnotoObject, ObjectType, PropertyDef } from '../../types/domain';
import type { PropertyValue } from '../../lib/types/propertyValues';
import type { TrashEntry } from '../../lib/db/TrashRepo';
import { propertyKindIcon } from '../../lib/icons/propertyKindIcon';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { Plus, X } from '../../lib/icons/ui';
import { objectLabel } from '../../lib/objectLabel';
import { asTypeColor } from '../../lib/typeColor';
import { GoneObjectChip } from '../object-chip/GoneObjectChip';
import { IconButton } from '../ui/IconButton';
import { ObjectChip } from '../ui/ObjectChip';
import { ObjectPicker } from './ObjectPicker';
import { PropertyRow } from '../ui/PropertyRow';

interface Props {
  def: PropertyDef;
  label: string;
  ids: string[];
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  onNavigate?: (id: string) => void;
  onSetValue: (defId: string, value: PropertyValue) => void;
  /** Makes an object of the property's type; resolves to its id ('' when it failed). */
  onCreateObject?: (title: string, typeId: string) => Promise<string>;
  extra?: ReactNode;
  onRemove?: (id: string) => void;
  trash: readonly TrashEntry[];
  onRestore?: (id: string) => void;
}

/** A property that links objects: their chips, and a picker over the ones of its type. */
export function ObjectValueRow({ def, label, ids, objects, objectTypes, onNavigate, onSetValue, onCreateObject, extra, onRemove, trash, onRestore }: Props): ReactElement {
  const [picking, setPicking] = useState(false);
  const add = useRef<HTMLButtonElement>(null);

  const remove = (id: string) => {
    onSetValue(def.id, ids.filter((x) => x !== id));
    onRemove?.(id);
  };
  const close = (refocus: boolean) => {
    setPicking(false);
    if (refocus) add.current?.focus();
  };

  return (
    <PropertyRow label={label} icon={propertyKindIcon(def.kind)}>
      <div className="object-refs">
        <div className="chips">
          {ids.map((id) => {
            const obj = objects.find((o) => o.id === id);
            if (!obj) return <MissingRef key={id} entry={trash.find((e) => e.id === id)} onRestore={onRestore} onRemove={() => remove(id)} />;
            const type = objectTypes.find((t) => t.id === obj.typeId);
            const title = objectLabel(obj.title);
            return (
              <span key={id} className="object-ref-chip">
                <ObjectChip variant="inline" objectId={id} peek title={title} color={asTypeColor(type?.color)} icon={resolveTypeIcon(type?.icon)} onClick={() => onNavigate?.(id)} />
                <IconButton label={`Remove ${title}`} size="sm" onClick={() => remove(id)}><X size={16} /></IconButton>
              </span>
            );
          })}
          <span className="prop-anchor">
            <button ref={add} type="button" className="object-add" aria-label={`Add ${label}`} aria-haspopup="dialog" aria-expanded={picking}
              onClick={() => (picking ? close(true) : setPicking(true))}>
              {ids.length === 0 ? <span>Empty</span> : <Plus size={14} aria-hidden />}
            </button>
            {picking && (
              <ObjectPicker def={def} label={label} ids={ids} objects={objects} objectTypes={objectTypes} onClose={close}
                onIds={(next) => onSetValue(def.id, next)} onCreateObject={onCreateObject} />
            )}
          </span>
        </div>
        {extra}
      </div>
    </PropertyRow>
  );
}

interface MissingRefProps {
  /** Set while the object waits in the Trash. */
  entry?: TrashEntry;
  onRestore?: (id: string) => void;
  onRemove: () => void;
}

/** A property chip naming an object that is gone. Remove stays visible, so the stale value is easy to clear. */
function MissingRef({ entry, onRestore, onRemove }: MissingRefProps) {
  return (
    <span className="object-ref-chip object-ref-chip--missing">
      <GoneObjectChip entry={entry} onRestore={onRestore} />
      <IconButton label={entry ? `Remove ${objectLabel(entry.title)}` : 'Remove deleted object'} size="sm" onClick={onRemove}><X size={16} /></IconButton>
    </span>
  );
}
