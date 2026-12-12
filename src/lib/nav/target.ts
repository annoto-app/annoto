import type { CalendarMode } from '../date/calendar';

/** The Settings page's sections (settings spec §3), in their order. */
export type SettingsSection = 'general' | 'types' | 'calendars' | 'recording' | 'dictation' | 'home' | 'ai' | 'keyboard' | 'import' | 'export' | 'sync';

export type ViewTarget =
  | { kind: 'object'; objectId: string }
  | { kind: 'day'; date: string }
  /** The Weekly review of the week starting `start`, a Monday 'yyyy-mm-dd' (lib/review/week). */
  | { kind: 'week'; start: string }
  /** The Calendar, on a view and a day when they are given (the Plan: `{ mode: 'day', date }`). One tab: opening it
   *  again moves that tab there. */
  | { kind: 'calendar'; mode?: CalendarMode; date?: string }
  | { kind: 'tag'; tagId: string }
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
    case 'collection': return `collection:${t.collectionId}`;
    default: return t.kind;
  }
}
