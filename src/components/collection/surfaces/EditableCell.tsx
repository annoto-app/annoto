import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { PropertyDef, AnnotoObject } from '../../../types/domain';
import type { Row } from '../../../lib/collections/types';
import { coerceValue, getValue, type PropertyValue } from '../../../lib/types/propertyValues';
import { nextTaskState, type TaskState } from '../../../lib/tasks/types';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../../stores/WorkspaceContext';
import { undoToast } from '../../home/undoToast';
import { LabelPicker } from '../../object-view/LabelPicker';
import { ObjectPicker } from '../../object-view/ObjectPicker';
import { useMoveDate } from '../../tasks/useMoveDate';
import { DateButton } from '../../ui/DateButton';
import { DueBadge } from '../../ui/DueBadge';
import { Input } from '../../ui/Input';
import { TriCheckbox } from '../../ui/TriCheckbox';
import { dateLabel } from '../../../lib/date/day';
import type { DisplayRow } from './surfaceTypes';
import { isBlockRow } from './rowLookups';

interface DateCellProps { row: Row; col: string; d: DisplayRow; today: string; name: string }

/** A day in a cell: the picker every date has, over a to-do's date or an object's date property. */
export function DateCell({ row, col, d, today, name }: DateCellProps): ReactElement | null {
  const { move } = useMoveDate();
  const own = isBlockRow(row) ? null : getValue((row as AnnotoObject).properties, col);
  const value = isBlockRow(row) ? d.due : typeof own === 'string' && own ? own : null;
  const badge = (day: string) => (col === 'due'
    ? <DueBadge due={day} today={today} done={d.done} repeat={d.repeat} time={d.time} />
    : <>{dateLabel(day, today)}</>);
  // Done is done: its day is read, as in every list.
  if (col === 'due' && d.done) return value ? badge(value) : null;
  const target = isBlockRow(row) ? { taskId: row.id } : { objectId: row.id, defId: col };
  return (
    <span className="cell-value cell-date">
      <DateButton value={value} id={col === 'due' ? d.id : `${d.id}:${col}`} about={d.title || 'Untitled'}
        label={value ? undefined : `Add ${name}`} onPick={(date) => move(target, date)}
        // A to-do's day comes off in its note; a property's day has Clear wherever it is edited.
        onClear={isBlockRow(row) ? undefined : () => move(target, null)}>
        {(trying) => (trying ?? value ? badge((trying ?? value)!) : null)}
      </DateButton>
    </span>
  );
}

interface EditableCellProps {
  row: Row;
  /** The column's property; none for the title. */
  def?: PropertyDef;
  name: string;
  editing: boolean;
  /** The editor is done: `refocus` puts the focus back on the cell, `down` on the one under it. */
  onDone: (refocus: boolean, down?: boolean) => void;
  children: ReactNode;
}

/** An object's title or property in a cell: read as before, and its editor while it is being written. */
export function EditableCell({ row, def, name, editing, onDone, children }: EditableCellProps): ReactElement {
  const ws = useWorkspaceStoreApi();
  const objects = useWorkspaceSelector((s) => s.objects);
  const types = useWorkspaceSelector((s) => s.objectTypes);
  const object = row as AnnotoObject;
  const raw = def ? getValue(object.properties, def.id) ?? null : object.title;

  /** One value written, with its Undo. A failed write is said by the workspace, which keeps the error. */
  async function save(next: PropertyValue): Promise<void> {
    const read = () => {
      const o = ws.getState().objects.find((x) => x.id === object.id);
      return (def ? getValue(o?.properties ?? null, def.id) : o?.title) ?? null;
    };
    const before = read();
    const set = async (value: PropertyValue) => {
      if (!def) return ws.getState().renameObject(object.id, String(value ?? ''));
      await ws.getState().setPropertyValue(object.id, def.id, value);
      await ws.getState().loadTasks(); // a task object's state and day are in the index too
    };
    if (JSON.stringify(before) === JSON.stringify(next)) return;
    await set(next);
    if (JSON.stringify(read()) === JSON.stringify(next)) undoToast(`${name} changed`, () => void set(before));
  }

  if (def?.kind === 'checkbox') {
    const state = (coerceValue('checkbox', raw) as TaskState | null) ?? 'open';
    return <TriCheckbox state={state} ariaLabel={`${name} of ${object.title || 'Untitled'}`} onCycle={() => void save(nextTaskState(state))} />;
  }
  if (def?.kind === 'label' || def?.kind === 'object') {
    return (
      <>
        <span className="cell-value">{children}</span>
        {editing && def.kind === 'label' ? (
          <LabelPicker label={name} value={raw == null ? '' : String(raw)} choices={def.choices ?? []} onClose={onDone}
            onPick={(choice) => void save(coerceValue('label', choice ?? ''))}
            onAddChoice={(choice) => {
              const type = types.find((t) => t.id === object.typeId)!;
              void ws.getState().updateType(type.id, { properties: type.properties.map((p) => (p.id === def.id ? { ...p, choices: [...(p.choices ?? []), choice] } : p)) });
            }} />
        ) : null}
        {editing && def.kind === 'object' ? (
          <ObjectPicker def={def} label={name} ids={Array.isArray(raw) ? raw : []} objects={objects} objectTypes={types} showLinked
            onClose={onDone} onIds={(ids) => void save(ids)} onCreateObject={(title, typeId) => ws.getState().createObjectTitled(title, typeId)} />
        ) : null}
      </>
    );
  }
  if (!editing) return <>{children}</>;
  return <CellInput kind={def?.kind} name={name} stored={raw == null ? '' : String(raw)} onSave={(text) => void save(def ? coerceValue(def.kind, text) : text.trim())} onDone={onDone} />;
}

interface CellInputProps { kind?: PropertyDef['kind']; name: string; stored: string; onSave: (text: string) => void; onDone: EditableCellProps['onDone'] }

/** A cell's text or number: Enter saves and goes down, Esc leaves what was there, leaving it saves. */
function CellInput({ kind, name, stored, onSave, onDone }: CellInputProps): ReactElement {
  // What it opened with: a value that changes elsewhere meanwhile is not written over by leaving the field as it was.
  const [initial] = useState(stored);
  // Set by Enter and Esc, which end the edit themselves: the blur that follows must not.
  const ended = useRef(false);
  const end = (text: string | null, refocus: boolean, down = false) => {
    if (ended.current) return;
    ended.current = true;
    if (text !== null && text !== initial) onSave(text);
    onDone(refocus, down);
  };
  // A number field with letters in it reads as empty: that is no number to save, not a number taken off.
  const written = (field: HTMLInputElement) => (field.validity.badInput ? null : field.value);
  return (
    <Input className="cell-input" size="sm" autoFocus type={kind === 'number' ? 'number' : 'text'} aria-label={name}
      defaultValue={initial} onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => end(written(e.currentTarget), false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        e.preventDefault();
        e.stopPropagation();
        end(e.key === 'Enter' ? written(e.currentTarget) : null, true, e.key === 'Enter');
      }} />
  );
}
