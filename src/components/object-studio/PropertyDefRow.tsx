import type { ReactElement } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react';
import type { ObjectType, PropertyDef, PropertyKind } from '../../types/domain';
import { PROPERTY_KINDS } from '../../lib/types/propertyKinds';
import { propertyKindIcon } from '../../lib/icons/propertyKindIcon';
import { MoreMenu, type MoreMenuItem } from '../ui/MoreMenu';
import { Select } from '../ui/Select';
import { ChoiceList } from './ChoiceList';
import { QuietField } from './QuietField';
import type { useDragOrder } from './useDragOrder';

interface Props {
  def: PropertyDef;
  objectTypes: ObjectType[];
  /** Changes the property as it is stored now, not as this row last drew it. */
  onChange: (edit: (def: PropertyDef) => PropertyDef) => void;
  /** Absent on a property not saved yet: it has no place in the order and nothing to remove. */
  saved?: { index: number; count: number; order: ReturnType<typeof useDragOrder>; onRemove: () => void };
  /** Esc in a new property's name. */
  onCancel?: () => void;
}

/** One property of a type: its name where it stands, its kind, and what the kind needs (a label's choices, an object's type). */
export function PropertyDefRow({ def, objectTypes, onChange, saved, onCancel }: Props): ReactElement {
  const menu: MoreMenuItem[] = saved ? [
    ...(saved.index > 0 ? [{ id: 'up', label: 'Move up', icon: <ArrowUp />, onSelect: () => saved.order.move(def.id, saved.index - 1) }] : []),
    ...(saved.index < saved.count - 1 ? [{ id: 'down', label: 'Move down', icon: <ArrowDown />, onSelect: () => saved.order.move(def.id, saved.index + 1) }] : []),
    { id: 'remove', label: 'Remove property', icon: <Trash2 />, danger: true, separated: true, onSelect: saved.onRemove },
  ] : [];
  return (
    <li className="prop-def" data-order-item="" data-move={saved ? `prop-${def.id}` : undefined} {...saved?.order.item(def.id)}>
      <span className="prop-def__lead" aria-hidden="true">
        {saved ? <span className="prop-def__grip" {...saved.order.handle(def.id)}><GripVertical size={14} /></span> : null}
        <span className="prop-def__kind">{propertyKindIcon(def.kind)}</span>
      </span>
      <QuietField className="prop-def__name" label="Property name" placeholder="Name this property" value={def.name} autoFocus={!saved} autoComplete="off"
        onCommit={(name) => onChange((d) => ({ ...d, name }))}
        onCancel={onCancel} />
      <span className="prop-def__end">
        {def.kind === 'object' ? (
          <Select size="sm" className="prop-def__pick" aria-label="Target type" value={def.targetTypeId ?? ''}
            onChange={(e) => { const targetTypeId = e.target.value || undefined; onChange((d) => ({ ...d, targetTypeId })); }}>
            <option value="">Any type</option>
            {objectTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        ) : null}
        <Select size="sm" className="prop-def__pick" aria-label="Property kind" value={def.kind}
          onChange={(e) => { const kind = e.target.value as PropertyKind; onChange((d) => ({ ...d, kind })); }}>
          {PROPERTY_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </Select>
        {saved ? <MoreMenu size="sm" label={`More for ${def.name}`} items={menu} /> : null}
      </span>
      {def.kind === 'label' && saved ? (
        <ChoiceList of={def.name} choices={def.choices ?? []} onChange={(edit) => onChange((d) => ({ ...d, choices: edit(d.choices ?? []) }))} />
      ) : null}
    </li>
  );
}
