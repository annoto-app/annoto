import type { AnnotoObject, PropertyKind } from '../../types/domain';
import type { TaskState } from '../tasks/types';

export type Surface = 'list' | 'table' | 'board' | 'agenda' | 'timeline' | 'gallery';

export type SourceDef =
  | { entity: 'object'; typeIds: 'any' | string[] }
  | { entity: 'block' };

export type Op =
  | 'is' | 'is_not' | 'any' | 'none'          // select / label / type
  | 'has' | 'nhas'                            // multi: tags, object-relations
  | 'eq' | 'gt' | 'lt' | 'between'            // number
  | 'dateEq' | 'before' | 'after'            // date absolute
  | 'overdue' | 'today' | 'week' | 'next7'   // date relative
  | 'checked' | 'unchecked' | 'stateIs'      // checkbox / three-state
  | 'contains' | 'is_text' | 'starts'        // text
  | 'empty' | 'nempty';                       // universal

export type Rule = { id: string; prop: string; cmp: Op; value?: unknown };
export type Group = { id: string; op: 'and' | 'or'; rules: (Group | Rule)[] };
export type FilterTree = Group;

export type ViewDef = {
  id: string;
  name: string;
  surface: Surface;
  group?: string[];
  sort?: { prop: string; dir: 'asc' | 'desc' }[];
  cols?: string[];
};

export type CollectionDef = {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  source: SourceDef;
  filter: FilterTree;
  views: ViewDef[];
};

/** A prop the builder/engine can use: built-in pseudo-prop OR a real PropertyDef.
 *  `kind` drives the operator set; 'tags' = multi-value name list, 'relation' = single
 *  related object (select-like). `isType` marks the built-in `type` pseudo-prop. */
export type PropMeta = {
  id: string;
  label: string;
  kind: PropertyKind | 'tags' | 'relation';
  options?: string[];
  /** Display labels for `options` whose stored value differs from its label (e.g. Type: id → name). */
  optionLabels?: Record<string, string>;
  isType?: boolean;
};

/** Todo block projected as a queryable row (entity 'block'). */
export type BlockRow = {
  id: string;
  entity: 'block';
  objectId: string;
  title: string;
  state: TaskState;
  checked: boolean;
  due: string | null;
  /** Repeat rule as stored, when the todo repeats. */
  repeat?: string | null;
  /** Time of day ('HH:MM'), when the todo has one. */
  time?: string | null;
  parent: string;
  parentTypeId: string;
  tags: string[];
  created: string | null;
};

export type Row = AnnotoObject | BlockRow;

export type EngineData = {
  objects: AnnotoObject[];
  blocks: BlockRow[];
  /** object id -> tag names applied to it */
  tagsByObject: Map<string, string[]>;
};
