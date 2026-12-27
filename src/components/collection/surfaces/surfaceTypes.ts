import type { ReactNode } from 'react';
import type { Row, ViewDef } from '../../../lib/collections/types';
import type { TypeColor } from '../../../lib/typeColor';
import type { AnnotoObject, PropertyDef } from '../../../types/domain';
import type { TaskState } from '../../../lib/tasks/types';
import type { SortLevel } from '../../../lib/collections/columnSort';

/** Per-object-type lookups the surfaces need (objects carry only ids). Provided by F5. */
export interface RowLookups {
  typeName: (typeId: string) => string;
  typeColor: (typeId: string) => TypeColor | undefined;
  typeIcon: (typeId: string) => ReactNode;
  /** Tri-state for task-shaped objects (checkbox or status label); null = not a task. */
  taskState: (o: AnnotoObject) => TaskState | null;
  /** column/cell value for a real property id on an object row (already display-formatted) */
  cell: (row: Row, prop: string) => ReactNode;
  /** header label for a column (property name, not its id) */
  colLabel?: (prop: string) => string;
  /** whether a column holds days: its cells keep a day on one line */
  isDate?: (prop: string) => boolean;
  /** a property value as plain text (board columns group on it) */
  text?: (row: Row, prop: string) => string;
  /** a label property's choices in their defined order (board column order) */
  choices?: (prop: string) => string[];
  /** the property ids of a row's own type, in the type's order (gallery card meta) */
  rowProps?: (row: Row) => string[];
  /** the property a column is on a row's own type; undefined when the row's type has none */
  def?: (row: Row, prop: string) => PropertyDef | undefined;
}

export interface SurfaceCtx {
  /** The view's sort, and a click on a column's title (table). */
  sort?: readonly SortLevel[];
  onSort?: (prop: string) => void;
  onNavigate?: (row: Row) => void;       // open a row's page
  onToggle?: (row: Row) => void;         // cycle a block row's todo state
  onMove?: (row: Row, state: TaskState) => void; // put a row straight into a state (board drag)
  /** How a row's date is moved from the row; undefined (or none) keeps it as words. */
  moveDate?: (row: Row) => ((date: string) => Promise<void>) | undefined;
  /** The table's cells are written in place (a view over the workspace); unset, they are only read. */
  editable?: boolean;
  leaving?: ReadonlySet<string>;         // rows just done, held where they were while they animate out
  added?: string | null;                 // the row just added, marked as it arrives
}

export interface SurfaceProps {
  rows: Row[];
  view: ViewDef;
  ctx: SurfaceCtx;
  lookups: RowLookups;
  today: string;                         // YYYY-MM-DD (injected; surfaces stay pure)
}

/** Normalized display fields for one row, regardless of object/block origin. */
export interface DisplayRow {
  id: string;
  isBlock: boolean;
  title: string;
  done: boolean;                         // block: state==='done'; object: task-shaped && state==='done'
  state: 'open' | 'doing' | 'done' | null; // block or task-shaped object
  due: string | null;
  /** Repeat rule as stored, for a repeating todo. */
  repeat?: string | null;
  /** Time of day ('HH:MM'), for a todo that has one. */
  time?: string | null;
  color: TypeColor | undefined;
  icon: ReactNode;
  typeLabel: string;                     // block: parent title; object: type name
  navable: boolean;
}
