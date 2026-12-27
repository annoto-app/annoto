import { useState, type ReactElement } from 'react';
import type { AnnotoObject, ObjectType, PropertyDef } from '../../types/domain';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { Plus } from '../../lib/icons/ui';
import { objectLabel } from '../../lib/objectLabel';
import { titleHolds } from '../../lib/titleHolds';
import { asTypeColor } from '../../lib/typeColor';
import { ListPicker, type PickOption } from '../ui/ListPicker';
import { Popover } from '../ui/Popover';

interface Props {
  def: PropertyDef;
  label: string;
  ids: string[];
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  onIds: (ids: string[]) => void;
  onClose: (refocus: boolean) => void;
  /** Makes an object of the property's type; resolves to its id ('' when it failed). */
  onCreateObject?: (title: string, typeId: string) => Promise<string>;
  /** Lists the linked ones too, before anything is typed: choosing one takes it off. Where no chips are there to remove them. */
  showLinked?: boolean;
}

const CREATE = 'create';
const MAX_FOUND = 8;

/** The objects a property can link, in a Popover: type to find one, or to make it. */
export function ObjectPicker({ def, label, ids, objects, objectTypes, onIds, onClose, onCreateObject, showLinked = false }: Props): ReactElement {
  const [query, setQuery] = useState('');
  const typed = query.trim();
  const target = objectTypes.find((t) => t.id === def.targetTypeId);
  const iconOf = (typeId: string) => {
    const type = objectTypes.find((t) => t.id === typeId);
    const color = asTypeColor(type?.color);
    return <span className="an-pop__ic" style={color ? { color: `var(--type-${color}-solid)` } : undefined} aria-hidden="true">{resolveTypeIcon(type?.icon)}</span>;
  };
  const row = (o: AnnotoObject, current?: boolean): PickOption =>
    ({ id: o.id, current, content: <>{iconOf(o.typeId)}<span className="an-pop__t">{objectLabel(o.title)}</span></> });
  const matches = (o: AnnotoObject) => typed === '' || titleHolds(o.title, typed);
  // Typing is for adding: a name and Enter never take a link off.
  const linked = objects.filter((o) => ids.includes(o.id) && matches(o));
  // Before anything is typed, the last changed: the person just written about is a click away.
  const found = objects
    .filter((o) => !o.inbox && !ids.includes(o.id) && (!def.targetTypeId || o.typeId === def.targetTypeId) && matches(o))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_FOUND);
  const isNew = typed !== '' && !objects.some((o) => o.typeId === def.targetTypeId && objectLabel(o.title).toLowerCase() === typed.toLowerCase());
  const options: PickOption[] = [
    ...(showLinked && typed === '' ? linked : []).map((o) => row(o, true)),
    ...found.map((o) => row(o)),
    ...(target && isNew && onCreateObject
      ? [{ id: CREATE, separated: true, content: <><Plus size={14} aria-hidden="true" /> <span className="an-pop__t">New {target.name} “{typed}”</span></> }] : []),
  ];

  const pick = (id: string) => {
    onClose(true);
    if (id !== CREATE) { onIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]); return; }
    if (target) void onCreateObject?.(typed, target.id).then((made) => { if (made) onIds([...ids, made]); });
  };

  return (
    <Popover label={`Add ${label}`} onClose={onClose}>
      <ListPicker label={`Find ${label}`} placeholder={target ? `Find or add a ${target.name.toLowerCase()}…` : 'Find an object…'} query={query} onQuery={setQuery}
        options={options} onPick={pick} empty={typed ? (linked.length ? `“${typed}” is linked already` : `Nothing matches “${typed}”`) : 'Nothing to link yet'} />
    </Popover>
  );
}
