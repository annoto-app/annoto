export type PropertyKind = 'text' | 'number' | 'date' | 'checkbox' | 'label' | 'object';

export interface PropertyDef {
  id: string;
  name: string;
  kind: PropertyKind;
  choices?: string[];      // label only
  targetTypeId?: string;   // object only; undefined = any object type
}

export interface ObjectTemplate {
  id: string;
  name: string;
  doc: ProseMirrorJSON;
  /** Title of a new object; may use {{date}}, {{time}}, {{title}} (lib/editor/template templateTitle). */
  title?: string;
  /** Property values a new object starts with, keyed by PropertyDef id. */
  properties?: Record<string, unknown>;
  /** Tags a new object starts with. */
  tagIds?: string[];
  /** Daily notes only: 0–6 (Sun–Sat) — used on that weekday instead of the default. */
  weekday?: number | null;
  /** Daily notes only: ids of the set's habits tracked on days this template applies to. */
  habitIds?: string[];
}

/** A daily habit. Defined once per template set; templates opt in by id, so a
 *  rename keeps its check-in history. */
export interface Habit {
  id: string;
  name: string;
  /** ISO day it was added; earlier days are neither missed nor counted. */
  since?: string;
}

export interface TemplateSet {
  templates: ObjectTemplate[];
  /** Applied automatically to new objects; null = start blank. */
  defaultId: string | null;
  /** Daily notes only: every habit any template can track. */
  habits?: Habit[];
}

export interface ObjectType {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  isBuiltin: boolean;
  properties: PropertyDef[];
  /** Docs new objects of this type can start from (see lib/editor/template). */
  templates?: TemplateSet | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnnotoObject {
  id: string;
  typeId: string;
  title: string;
  properties: Record<string, unknown> | null;
  inbox: boolean;
  createdAt: string;
  updatedAt: string;
  /** Starred: its place in the sidebar's Favorites (lower first); null or absent when not starred. */
  favoritePosition?: number | null;
}

export type ProseMirrorJSON = {
  type: string;
  content?: ProseMirrorJSON[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  attrs?: Record<string, unknown>;
};

export interface BlockContent {
  doc: ProseMirrorJSON;
  attrs?: {
    level?: 1 | 2 | 3;
    language?: string;
    checked?: boolean;
    queryId?: string;
  };
}

export type BlockType =
  | 'paragraph'
  | 'heading'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'quote'
  | 'code'
  | 'divider'
  | 'queryEmbed';

export interface Block {
  id: string;
  objectId: string;
  parentBlockId: string | null;
  position: number;
  type: BlockType;
  content: BlockContent;
  createdAt: string;
  updatedAt: string;
}

export interface WikilinkAttrs {
  targetId: string;
  label: string;
}

export interface Backlink {
  sourceObjectId: string;
  sourceObjectTitle: string;
  /** First citing phrase — kept for single-snippet consumers. */
  snippet: string;
  /** Every citing phrase, one per source block (links are unique per
   *  (source, target), so multiple mentions share this one row). */
  snippets: string[];
  /** Section (heading) each snippet sits under, aligned with `snippets`. */
  sections?: (string | null)[];
}

export interface IncomingRelation {
  sourceObjectId: string;
  sourceObjectTitle: string;
  sourcePropertyId: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string | null;
  createdAt: string;
}

// Legacy query types. The live query backend was removed in the collections unification;
// these are retained only for the boot port (migrations.ts → queryToFilterTree) that converts
// any pre-unification `queries` rows into collection_defs. Not used by the running app.
export type QueryViewMode = 'list' | 'table' | 'kanban' | 'gallery';

export type QueryMatchMode = 'all' | 'any';

export type PropertyOp =
  | 'contains' | 'equals'           // text
  | 'eq' | 'lt' | 'gt'              // number
  | 'dateEq' | 'before' | 'after'  // date
  | 'isChecked' | 'isUnchecked'    // checkbox (no value)
  | 'labelEquals'                  // label
  | 'includes';                    // object (value = target object id)

export type QueryFilter =
  | { kind: 'tag'; tagId: string }
  | { kind: 'collection'; collectionId: string }
  | { kind: 'property'; propId: string; op: PropertyOp; value?: string }
  | { kind: 'inbox' };

export interface Query {
  id: string;
  name: string;
  /** Target types (1+). Legacy rows with only type_id map to a single-element array. */
  typeIds: string[];
  matchMode: QueryMatchMode;
  filters: QueryFilter[];
  viewMode: QueryViewMode;
  groupBy: string | null;
  ownerTypeId: string | null;
  createdAt: string;
}
