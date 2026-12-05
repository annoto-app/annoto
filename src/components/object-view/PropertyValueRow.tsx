import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PropertyDef, AnnotoObject, ObjectType } from '../../types/domain';
import { coerceValue, type PropertyValue } from '../../lib/types/propertyValues';
import { Input } from '../ui/Input';
import { TriCheckbox } from '../ui/TriCheckbox';
import { nextTaskState, type TaskState } from '../../lib/tasks/types';
import { IconButton } from '../ui/IconButton';
import { ObjectChip } from '../ui/ObjectChip';
import { Plus, X } from '../../lib/icons/ui';
import { Badge } from '../ui/Badge';
import { dateLabel, todayIso } from '../../lib/date/day';
import { PropertyRow } from '../ui/PropertyRow';
import { propertyKindIcon } from '../../lib/icons/propertyKindIcon';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { objectLabel } from '../../lib/objectLabel';
import type { TrashEntry } from '../../lib/db/TrashRepo';
import { Button } from '../ui/Button';

interface Props {
  def: PropertyDef;
  value: PropertyValue | undefined;
  onSetValue: (defId: string, value: PropertyValue) => void;
  // object-kind only
  objects?: AnnotoObject[];
  objectTypes?: ObjectType[];
  searchObjects?: (query: string) => Promise<AnnotoObject[]>;
  onNavigate?: (id: string) => void;
  /** object-kind: shown after the linked chips (a Meeting note's proposals). */
  extra?: ReactNode;
  /** object-kind: told when the person removes a linked chip. */
  onRemove?: (id: string) => void;
  /** object-kind: deleted objects still in the Trash; a chip naming one offers Restore. */
  trash?: readonly TrashEntry[];
  onRestore?: (id: string) => void;
}

export function PropertyValueRow({ def, value, onSetValue, objects, objectTypes, searchObjects, onNavigate, extra, onRemove, trash, onRestore }: Props) {
  const [draft, setDraft] = useState(
    Array.isArray(value) || value === null || value === undefined ? '' : String(value),
  );
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (Array.isArray(value) || value === null || value === undefined) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync the draft when the underlying value changes
    setDraft(String(value));
  }, [value]);

  // Focus the freshly-revealed control when the cell is clicked into edit mode.
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const label = def.name || 'Untitled';

  if (def.kind === 'object') {
    return (
      <ObjectValueRow
        def={def}
        label={label}
        ids={Array.isArray(value) ? value : []}
        objects={objects ?? []}
        objectTypes={objectTypes ?? []}
        searchObjects={searchObjects}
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
      <PropertyRow label={label} icon={propertyKindIcon(def.kind)}>
        <TriCheckbox
          state={state}
          label={label}
          onCycle={() => onSetValue(def.id, nextTaskState(state))}
        />
      </PropertyRow>
    );
  }

  if (def.kind === 'label') {
    const choices = def.choices ?? [];
    const current = typeof value === 'string' ? value : '';
    const missing = current && !choices.includes(current);
    if (!editing) {
      return (
        <PropertyRow
          label={label}
          icon={propertyKindIcon(def.kind)}
          editable
          placeholder="Empty"
          onClick={() => setEditing(true)}
        >
          {current ? <Badge pill>{current}</Badge> : null}
        </PropertyRow>
      );
    }
    return (
      <PropertyRow label={label} icon={propertyKindIcon(def.kind)} editable>
        <select
          aria-label={label}
          value={current}
          autoFocus
          onBlur={() => setEditing(false)}
          onChange={(e) => onSetValue(def.id, coerceValue('label', e.target.value))}
        >
          <option value="">—</option>
          {missing && <option value={current}>{current}</option>}
          {choices.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </PropertyRow>
    );
  }

  const inputType = def.kind === 'number' ? 'number' : def.kind === 'date' ? 'date' : 'text';
  if (!editing) {
    return (
      <PropertyRow
        label={label}
        icon={propertyKindIcon(def.kind)}
        editable
        placeholder="Empty"
        onClick={() => setEditing(true)}
      >
        {draft ? <DisplayText>{def.kind === 'date' ? dateLabel(draft, todayIso()) : draft}</DisplayText> : null}
      </PropertyRow>
    );
  }
  return (
    <PropertyRow label={label} icon={propertyKindIcon(def.kind)} editable>
      <Input
        ref={inputRef}
        type={inputType}
        aria-label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          onSetValue(def.id, coerceValue(def.kind, draft));
          setEditing(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setEditing(false);
        }}
      />
    </PropertyRow>
  );
}

/** Plain read-only value text inside an inline-edit cell. */
function DisplayText({ children }: { children: React.ReactNode }) {
  return <span className="property-display">{children}</span>;
}

interface ObjectRowProps {
  def: PropertyDef;
  label: string;
  ids: string[];
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  searchObjects?: (query: string) => Promise<AnnotoObject[]>;
  onNavigate?: (id: string) => void;
  onSetValue: (defId: string, value: PropertyValue) => void;
  extra?: ReactNode;
  onRemove?: (id: string) => void;
  trash: readonly TrashEntry[];
  onRestore?: (id: string) => void;
}

function ObjectValueRow({ def, label, ids, objects, objectTypes, searchObjects, onNavigate, onSetValue, extra, onRemove, trash, onRestore }: ObjectRowProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AnnotoObject[]>([]);
  const [picking, setPicking] = useState(false); // the search box only shows while adding

  function remove(id: string) {
    onSetValue(def.id, ids.filter((x) => x !== id));
    onRemove?.(id);
  }

  function add(id: string) {
    if (!ids.includes(id)) onSetValue(def.id, [...ids, id]);
    close();
  }

  function close() {
    setQuery('');
    setResults([]);
    setPicking(false);
  }

  function runSearch(q: string) {
    setQuery(q);
    if (!q.trim() || !searchObjects) {
      setResults([]);
      return;
    }
    void searchObjects(q).then((found) =>
      setResults(found.filter((o) => !def.targetTypeId || o.typeId === def.targetTypeId)),
    );
  }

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
                <ObjectChip
                  variant="inline"
                  title={title}
                  color={asTypeColor(type?.color)}
                  icon={resolveTypeIcon(type?.icon)}
                  onClick={() => onNavigate?.(id)}
                />
                <IconButton label={`Remove ${title}`} size="sm" onClick={() => remove(id)}><X size={16} /></IconButton>
              </span>
            );
          })}
          {!picking && (
            <button type="button" className="object-add" aria-label={`Add ${label}`} onClick={() => setPicking(true)}>
              {ids.length === 0 ? <span>Empty</span> : <Plus size={14} aria-hidden />}
            </button>
          )}
        </div>
        {extra}
        {picking && (
          <div className="object-picker">
            <Input
              role="combobox"
              aria-label={`Find ${label}`}
              aria-expanded={results.length > 0}
              autoFocus
              value={query}
              placeholder="Search…"
              onChange={(e) => runSearch(e.target.value)}
              onBlur={() => { window.setTimeout(close, 150); }}
              onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
            />
            {results.length > 0 && (
              <ul role="listbox" className="object-picker-results">
                {results.filter((o) => !ids.includes(o.id)).map((o) => (
                  <li key={o.id} role="option">
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(o.id)}>{objectLabel(o.title)}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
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

/** A chip naming an object that is gone: its title and Restore while it is in the Trash, "Deleted" once it is gone for good.
 *  Remove stays visible, so the stale value is easy to clear. */
function MissingRef({ entry, onRestore, onRemove }: MissingRefProps) {
  const title = entry ? objectLabel(entry.title) : 'Deleted';
  return (
    <span className="object-ref-chip object-ref-chip--missing">
      <ObjectChip variant="inline" title={title} disabled />
      {entry && <span className="object-ref-note">In Trash</span>}
      {entry && onRestore && (
        <Button variant="ghost" size="sm" aria-label={`Restore ${title}`} onClick={() => onRestore(entry.id)}>Restore</Button>
      )}
      <IconButton label={entry ? `Remove ${title}` : 'Remove deleted object'} size="sm" onClick={onRemove}><X size={16} /></IconButton>
    </span>
  );
}
