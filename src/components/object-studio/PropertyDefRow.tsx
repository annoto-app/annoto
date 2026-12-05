import type { PropertyDef, PropertyKind, ObjectType } from '../../types/domain';
import { PROPERTY_KINDS, parseChoices, serializeChoices } from '../../lib/types/propertyKinds';
import { IconButton } from '../ui/IconButton';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { X } from '../../lib/icons/ui';

interface Props {
  def: PropertyDef;
  onChange: (def: PropertyDef) => void;
  onRemove: () => void;
  objectTypes: ObjectType[];
}

export function PropertyDefRow({ def, onChange, onRemove, objectTypes }: Props) {
  return (
    <div className="property-def-row">
      <Input
        size="sm"
        aria-label="Property name"
        value={def.name}
        onChange={(e) => onChange({ ...def, name: e.target.value })}
      />
      <Select
        size="sm"
        aria-label="Property kind"
        value={def.kind}
        onChange={(e) => onChange({ ...def, kind: e.target.value as PropertyKind })}
      >
        {PROPERTY_KINDS.map((k) => (
          <option key={k.kind} value={k.kind}>{k.label}</option>
        ))}
      </Select>
      {def.kind === 'label' && (
        <Input
          size="sm"
          aria-label="Choices"
          placeholder="Comma-separated"
          value={serializeChoices(def.choices)}
          onChange={(e) => onChange({ ...def, choices: parseChoices(e.target.value) })}
        />
      )}
      {def.kind === 'object' && (
        <Select
          size="sm"
          aria-label="Target type"
          value={def.targetTypeId ?? ''}
          onChange={(e) => onChange({ ...def, targetTypeId: e.target.value || undefined })}
        >
          <option value="">Any object</option>
          {objectTypes.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
      )}
      <IconButton label="Remove property" size="sm" onClick={onRemove}><X size={16} /></IconButton>
    </div>
  );
}
