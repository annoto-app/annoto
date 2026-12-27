import { useState, type ReactElement } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { Input } from '../ui/Input';
import { EmptyState } from '../ui/EmptyState';
import { Search } from '../../lib/icons/ui';
import { DueButton } from '../ui/DateButton';
import { useMoveDate } from '../tasks/useMoveDate';
import { TriCheckbox } from '../ui/TriCheckbox';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { coerceValue, getValue } from '../../lib/types/propertyValues';
import { nextTaskState } from '../../lib/tasks/types';
import { resolveTaskDef, taskStateFromLabel, nextLabelChoice } from '../../lib/tasks/statusLabel';
import type { TaskState } from '../../lib/tasks/types';
import type { PropertyDef } from '../../types/domain';
import { objectLabel } from '../../lib/objectLabel';
import { todayIso } from '../../lib/date/day';

/**
 * Block-level NodeView for the `objectEmbed` node. Reads its `objectId` from
 * `node.attrs` and persists changes through the editor's `updateAttributes`.
 * Read-only inside the document (`contentEditable={false}`).
 *
 * Rendering logic:
 * - `objectId == null` → inline object picker (filter by title, exclude dailies, top 9).
 * - objectId set but object not in store → "Missing object" (dangling reference).
 * - object's type has a checkbox def, or (absent that) a status-label def
 *   (Todo/Doing/Done choices) → task row (.app-carry) with TriCheckbox that
 *   cycles state via setPropertyValue. The checkbox shows even when value is UNSET
 *   (displays 'open'); first cycle SETS the property. This differs from TasksView's
 *   object-task rows, which only show tasks with an explicitly SET checkbox value —
 *   here the user deliberately embedded the object, so the checkbox is always shown.
 * - otherwise → an object row (ObjectRefChip, store-connected: title, type icon and color, date or type, a menu).
 */
export function ObjectEmbedNodeView({ node, updateAttributes }: NodeViewProps): ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const setPropertyValue = useWorkspaceSelector((s) => s.setPropertyValue);
  const { move } = useMoveDate();
  const { openTarget } = useNav();

  const [query, setQuery] = useState('');

  const objectId = (node.attrs.objectId as string | null) ?? null;

  // — Picker mode (objectId not yet set) —
  if (objectId === null) {
    const q = query.toLowerCase();
    const filtered = objects
      .filter((o) => {
        if (o.typeId === dailyNoteTypeId) return false;
        if (q && !o.title.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 9);

    return (
      <NodeViewWrapper className="object-embed-nodeview" contentEditable={false}>
        <div className="object-embed object-embed--picker">
          <Input
            autoFocus
            placeholder="Search objects…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search objects to embed"
          />
          {filtered.length > 0 && (
            <ul className="object-picker-results">
              {filtered.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => updateAttributes({ objectId: o.id })}
                  >
                    {objectLabel(o.title)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {filtered.length === 0 && query && (
            <EmptyState className="app-palette__empty" role="status" icon={<Search />} title={`No objects match “${query}”`} />
          )}
        </div>
      </NodeViewWrapper>
    );
  }

  // — Resolve object —
  const object = objects.find((o) => o.id === objectId) ?? null;

  // — Dangling reference —
  if (!object) {
    return (
      <NodeViewWrapper className="object-embed-nodeview" contentEditable={false}>
        <div className="object-embed object-embed--missing">Missing object</div>
      </NodeViewWrapper>
    );
  }

  // — Resolve type and its property defs —
  const type = objectTypes.find((t) => t.id === object.typeId) ?? null;
  const defs: PropertyDef[] = type?.properties ?? [];

  // Winning task-state def (checkbox first, else status label) — issue #81.
  const resolved = resolveTaskDef(defs);
  const checkboxDef = resolved?.kind === 'checkbox' ? resolved.def : null;
  const statusDef = resolved?.kind === 'status' ? resolved.def : null;

  // — Task-object row —
  if (checkboxDef || statusDef) {
    const stateDef = (checkboxDef ?? statusDef)!;
    const rawState = getValue(object.properties, stateDef.id);
    // Display 'open' when unset — first cycle SETS the property
    const state: TaskState = checkboxDef
      ? ((coerceValue('checkbox', rawState) as TaskState) ?? 'open')
      : taskStateFromLabel(rawState);
    const cycle = () => {
      if (checkboxDef) {
        void setPropertyValue(object.id, checkboxDef.id, nextTaskState(state));
      } else {
        const choice = nextLabelChoice(statusDef!, state);
        if (choice !== null) void setPropertyValue(object.id, statusDef!.id, choice);
      }
    };

    // First date def for due badge
    const dateDef = defs.find((d) => d.kind === 'date') ?? null;
    const rawDate = dateDef ? getValue(object.properties, dateDef.id) : undefined;
    const dueDate = typeof rawDate === 'string' && rawDate.length > 0 ? rawDate : null;
    const todayStr = todayIso(); // local day: toISOString() is UTC and flips the date near midnight
    return (
      <NodeViewWrapper className="object-embed-nodeview" contentEditable={false}>
        <div className="object-embed app-carry">
          <TriCheckbox state={state} onCycle={cycle} ariaLabel={objectLabel(object.title)} />
          <button
            type="button"
            className={`app-task-obj${state === 'done' ? ' done' : ''}`}
            onClick={() => openTarget({ kind: 'object', objectId: object.id })}
          >
            {objectLabel(object.title)}
          </button>
          {state !== 'done' && (
            <DueButton due={dueDate} today={todayStr} id={object.id} about={objectLabel(object.title)}
              onPick={dateDef ? (date) => move({ objectId: object.id, defId: dateDef.id }, date) : undefined} />
          )}
        </div>
      </NodeViewWrapper>
    );
  }

  // — Non-task object → one object row —
  return (
    <NodeViewWrapper className="object-embed-nodeview" contentEditable={false}>
      <div className="object-embed object-embed--ref">
        <ObjectRefChip
          objectId={object.id}
          object={object}
          variant="row"
          menu
          onSelect={(id) => openTarget({ kind: 'object', objectId: id })}
        />
      </div>
    </NodeViewWrapper>
  );
}
