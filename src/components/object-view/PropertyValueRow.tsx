import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PropertyDef, AnnotoObject, ObjectType } from '../../types/domain';
import { coerceValue, type PropertyValue } from '../../lib/types/propertyValues';
import { nextTaskState, type TaskState } from '../../lib/tasks/types';
import { dateLabel, todayIso } from '../../lib/date/day';
import { propertyKindIcon } from '../../lib/icons/propertyKindIcon';
import type { TrashEntry } from '../../lib/db/TrashRepo';
import { Badge } from '../ui/Badge';
import { DatePicker } from '../ui/DatePicker';
import { Input } from '../ui/Input';
import { Popover } from '../ui/Popover';
import { PropertyRow } from '../ui/PropertyRow';
import { TriCheckbox } from '../ui/TriCheckbox';
import { LabelPicker } from './LabelPicker';
import { ObjectValueRow } from './ObjectValueRow';

interface Props {
  def: PropertyDef;
  value: PropertyValue | undefined;
  onSetValue: (defId: string, value: PropertyValue) => void;
  /** label-kind: adds a choice to the property, for every object of the type. */
  onAddChoice?: (defId: string, choice: string) => void;
  // object-kind only
  objects?: AnnotoObject[];
  objectTypes?: ObjectType[];
  /** object-kind: makes an object of the property's type, to link it at once. */
  onCreateObject?: (title: string, typeId: string) => Promise<string>;
  onNavigate?: (id: string) => void;
  /** object-kind: shown after the linked chips (a Meeting note's proposals). */
  extra?: ReactNode;
  /** object-kind: told when the person removes a linked chip. */
  onRemove?: (id: string) => void;
  /** object-kind: deleted objects still in the Trash; a chip naming one offers Restore. */
  trash?: readonly TrashEntry[];
  onRestore?: (id: string) => void;
}

/** One property of an object: its value for reading, and the editor its kind takes when it is clicked. */
export function PropertyValueRow({ def, value, onSetValue, onAddChoice, objects, objectTypes, onCreateObject, onNavigate, extra, onRemove, trash, onRestore }: Props) {
  const stored = Array.isArray(value) || value === null || value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(stored);
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef<HTMLButtonElement>(null);
  // Set by Esc: the blur that follows must not save what was typed.
  const dropped = useRef(false);

  // Focus the freshly-revealed control when the cell is clicked into edit mode.
  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  const label = def.name || 'Untitled';
  const icon = propertyKindIcon(def.kind);

  if (def.kind === 'object') {
    return (
      <ObjectValueRow
        def={def}
        label={label}
        ids={Array.isArray(value) ? value : []}
        objects={objects ?? []}
        objectTypes={objectTypes ?? []}
        onCreateObject={onCreateObject}
        onNavigate={onNavigate}
        onSetValue={onSetValue}
        extra={extra}
        onRemove={onRemove}
        trash={trash ?? []}
        onRestore={onRestore}
      />
    );
  }

  // Checkbox is already a compact display control — no reveal needed.
  // Value is a TaskState string ('open'|'doing'|'done'); legacy booleans coerce on read.
  if (def.kind === 'checkbox') {
    // Unset checkbox (null) displays as 'open'; the first cycle SETS the property.
    const state = (coerceValue('checkbox', value) as TaskState | null) ?? 'open';
    return (
      <PropertyRow label={label} icon={icon}>
        <TriCheckbox state={state} ariaLabel={label} onCycle={() => onSetValue(def.id, nextTaskState(state))} />
      </PropertyRow>
    );
  }

  const close = (refocus: boolean) => {
    setEditing(false);
    if (refocus) valueRef.current?.focus();
  };

  // A label and a date keep showing while their picker is open under them: nothing in the row moves.
  if (def.kind === 'label' || def.kind === 'date') {
    const shown = def.kind === 'label' ? <Badge pill>{stored}</Badge> : <DisplayText>{dateLabel(stored, todayIso())}</DisplayText>;
    return (
      <PropertyRow label={label} icon={icon} onEdit={() => setEditing((on) => !on)} open={editing} editRef={valueRef} picker={editing ? (
        def.kind === 'label' ? (
          <LabelPicker label={label} value={stored} choices={def.choices ?? []} onClose={close}
            onPick={(choice) => onSetValue(def.id, coerceValue('label', choice ?? ''))}
            onAddChoice={onAddChoice ? (choice) => onAddChoice(def.id, choice) : undefined} />
        ) : (
          <Popover label={label} onClose={close}>
            <DatePicker label={label} value={stored || null} onPick={(date) => { onSetValue(def.id, date); close(true); }}
              onClear={() => { onSetValue(def.id, coerceValue('date', '')); close(true); }} />
          </Popover>
        )
      ) : null}>
        {stored ? shown : null}
      </PropertyRow>
    );
  }

  if (!editing) {
    return (
      <PropertyRow label={label} icon={icon} editRef={valueRef} onEdit={() => { setDraft(stored); setEditing(true); }}>
        {stored ? <DisplayText>{stored}</DisplayText> : null}
      </PropertyRow>
    );
  }
  return (
    <PropertyRow label={label} icon={icon} className="an-prop--editing">
      <Input
        ref={inputRef}
        size="sm"
        type={def.kind === 'number' ? 'number' : 'text'}
        aria-label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (!dropped.current && draft !== stored) onSetValue(def.id, coerceValue(def.kind, draft));
          dropped.current = false;
          setEditing(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') dropped.current = true;
          if (e.key !== 'Enter' && e.key !== 'Escape') return;
          e.stopPropagation();
          e.currentTarget.blur();
          // Back to the value, once it is drawn again: Tab goes on to the next property.
          requestAnimationFrame(() => valueRef.current?.focus());
        }}
      />
    </PropertyRow>
  );
}

/** Plain read-only value text inside an inline-edit cell. */
function DisplayText({ children }: { children: ReactNode }) {
  return <span className="property-display">{children}</span>;
}
