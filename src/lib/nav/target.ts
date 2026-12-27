/** The Settings page's sections (settings spec §3), in their order. */
export const SETTINGS_SECTIONS = ['general', 'types', 'calendars', 'recording', 'dictation', 'home', 'ai', 'keyboard', 'import', 'export', 'sync'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type ViewTarget =
  | { kind: 'object'; objectId: string }
  | { kind: 'day'; date: string }
  /** The Weekly review of the week whose Monday is `start`, 'yyyy-mm-dd' (lib/review/week weekOf). */
  | { kind: 'week'; start: string }
  | { kind: 'calendar' }
  | { kind: 'tag'; tagId: string }
  /** Every object of a type. */
  | { kind: 'type'; typeId: string }
  | { kind: 'collection'; collectionId: string } // collectionId = a collection_def id
  | { kind: 'home' }
  | { kind: 'tasks' }
  | { kind: 'inbox' }
  | { kind: 'trash' }
  /** No section: it opens where something is missing, else on General. Types can open on one type
   *  (and one of its templates): "Save as template" lands there. */
  | { kind: 'settings'; section?: SettingsSection; typeId?: string; templateId?: string };

/** Stable string identity for a target — used as a render key and for dedupe. */
export function targetKey(t: ViewTarget): string {
  switch (t.kind) {
    case 'object': return `object:${t.objectId}`;
    case 'day': return `day:${t.date}`;
    case 'week': return `week:${t.start}`;
    case 'tag': return `tag:${t.tagId}`;
    case 'type': return `type:${t.typeId}`;
    case 'collection': return `collection:${t.collectionId}`;
    default: return t.kind;
  }
}
