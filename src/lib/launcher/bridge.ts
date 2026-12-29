import type { ProseMirrorJSON } from '../../types/domain';
import type { ViewTarget } from '../nav/target';
import { base64ToBlob, checkAttachment } from '../media/media';
import { mediaBlock, paragraph } from '../capture/blocks';
import type { LauncherEvent } from './events';

/** What the launcher window asks the main window for (a JSON string event). */
export type LauncherRequest =
  /** What it shows before anything is typed. */
  | { id: number; op: 'start' }
  | { id: number; op: 'search'; q: string }
  | { id: number; op: 'capture'; dest: Dest; text: string }
  | { id: number; op: 'link'; dest: Dest; url: string }
  | { id: number; op: 'media'; dest: Dest; kind: 'image' | 'audio'; name: string; mime: string; data: string; duration?: number; peaks?: number[] }
  | { id: number; op: 'open'; target: ViewTarget }
  /** Join a calendar event's call, or open its notes; the event is named, never sent back. */
  | { id: number; op: 'event'; act: 'join' | 'notes'; day: string; key: string };

export type Dest = 'inbox' | 'today';

/** An object with enough to draw its row like the ⌘K palette does. */
export interface LauncherHit {
  objectId: string;
  title: string;
  icon: string | null;
  color: string | null;
  /** The quiet detail at the row's end (object-chip/refMeta); '' when there is none. */
  meta: string;
  /** The note's words around the match, when the title alone doesn't say why it was found. */
  snippet?: string;
}

export interface LauncherStart {
  events: LauncherEvent[];
  recent: LauncherHit[];
}

export type LauncherReply =
  | { id: number; ok: true }
  | { id: number; start: LauncherStart }
  | { id: number; results: LauncherHit[] }
  | { id: number; error: string };

export interface LauncherDeps {
  start(): Promise<LauncherStart>;
  search(q: string): Promise<LauncherHit[]>;
  captureBlock(dest: Dest, title: string, block: ProseMirrorJSON | null): Promise<void>;
  saveAttachment(file: Blob, name: string): Promise<string>;
  open(target: ViewTarget): void;
  event(act: 'join' | 'notes', day: string, key: string): Promise<void>;
}

const OPS = new Set(['start', 'search', 'capture', 'link', 'media', 'open', 'event']);
/** The pages the launcher goes to, beside an object and a day. */
const PAGES = new Set(['home', 'calendar', 'inbox', 'tasks', 'trash', 'settings']);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isTarget(t: unknown): t is ViewTarget {
  const { kind, objectId, date } = (t ?? {}) as Record<string, unknown>;
  if (kind === 'object') return typeof objectId === 'string';
  if (kind === 'day') return typeof date === 'string' && ISO_DAY.test(date);
  return typeof kind === 'string' && PAGES.has(kind);
}
const isEvent = (r: Record<string, unknown>): boolean => (r.act === 'join' || r.act === 'notes') && typeof r.day === 'string' && typeof r.key === 'string';

/** The payload comes from another window: check the shape before trusting it. */
export function parseLauncherRequest(line: string): LauncherRequest | null {
  try {
    const r = JSON.parse(line) as Record<string, unknown>;
    if (typeof r.id !== 'number' || typeof r.op !== 'string' || !OPS.has(r.op)) return null;
    if ('dest' in r && r.dest !== 'inbox' && r.dest !== 'today') return null;
    if (r.op === 'open' && !isTarget(r.target)) return null;
    if (r.op === 'event' && !isEvent(r)) return null;
    return r as unknown as LauncherRequest;
  } catch {
    return null;
  }
}

export async function handleLauncherRequest(req: LauncherRequest, deps: LauncherDeps): Promise<LauncherReply> {
  try {
    switch (req.op) {
      case 'start':
        return { id: req.id, start: await deps.start() };
      case 'search':
        return { id: req.id, results: req.q.trim() ? await deps.search(req.q) : [] };
      case 'capture':
        await deps.captureBlock(req.dest, req.text, req.dest === 'today' ? paragraph(req.text) : null);
        return { id: req.id, ok: true };
      case 'link':
        if (!/^https?:\/\//i.test(req.url)) throw new Error('Not a web link');
        await deps.captureBlock(req.dest, req.url, paragraph(req.url, req.url));
        return { id: req.id, ok: true };
      case 'media': {
        const blob = base64ToBlob(req.data, req.mime);
        const invalid = checkAttachment(blob, req.kind);
        if (invalid) throw new Error(invalid);
        const attachmentId = await deps.saveAttachment(blob, req.name);
        await deps.captureBlock(req.dest, req.name, mediaBlock(req.kind, attachmentId, req));
        return { id: req.id, ok: true };
      }
      case 'open':
        deps.open(req.target);
        return { id: req.id, ok: true };
      case 'event':
        await deps.event(req.act, req.day, req.key);
        return { id: req.id, ok: true };
    }
  } catch (e) {
    return { id: req.id, error: e instanceof Error ? e.message : String(e) };
  }
}
