import type { ProseMirrorJSON } from '../../types/domain';
import type { SearchHit } from '../db/SearchRepo';
import { base64ToBlob, checkAttachment } from '../media/media';

/** What the launcher window asks the main window for (a JSON string event). */
export type LauncherRequest =
  | { id: number; op: 'search'; q: string }
  | { id: number; op: 'capture'; dest: Dest; text: string }
  | { id: number; op: 'link'; dest: Dest; url: string }
  | { id: number; op: 'media'; dest: Dest; kind: 'image' | 'audio'; name: string; mime: string; data: string; duration?: number; peaks?: number[] }
  | { id: number; op: 'open'; objectId: string };

export type Dest = 'inbox' | 'today';

/** A search hit with enough of its type to draw the row like the ⌘K palette does. */
export interface LauncherHit {
  objectId: string;
  title: string;
  type?: { name: string; icon: string | null; color: string | null };
}

export type LauncherReply =
  | { id: number; ok: true }
  | { id: number; results: LauncherHit[] }
  | { id: number; error: string };

export interface LauncherDeps {
  searchHits(q: string): Promise<SearchHit[]>;
  typeOf(objectId: string): LauncherHit['type'];
  captureBlock(dest: Dest, title: string, block: ProseMirrorJSON | null): Promise<void>;
  saveAttachment(file: Blob, name: string): Promise<string>;
  openObject(objectId: string): void;
}

const OPS = new Set(['search', 'capture', 'link', 'media', 'open']);

/** The payload comes from another window: check the shape before trusting it. */
export function parseLauncherRequest(line: string): LauncherRequest | null {
  try {
    const r = JSON.parse(line) as Record<string, unknown>;
    if (typeof r.id !== 'number' || typeof r.op !== 'string' || !OPS.has(r.op)) return null;
    if ('dest' in r && r.dest !== 'inbox' && r.dest !== 'today') return null;
    return r as unknown as LauncherRequest;
  } catch {
    return null;
  }
}

function paragraph(text: string, href?: string): ProseMirrorJSON {
  return { type: 'paragraph', content: [{ type: 'text', text, ...(href ? { marks: [{ type: 'link', attrs: { href } }] } : {}) }] };
}

export async function handleLauncherRequest(req: LauncherRequest, deps: LauncherDeps): Promise<LauncherReply> {
  try {
    switch (req.op) {
      case 'search': {
        const hits = req.q.trim() ? await deps.searchHits(req.q) : [];
        return { id: req.id, results: hits.map(({ objectId, title }) => ({ objectId, title, type: deps.typeOf(objectId) })) };
      }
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
        const block: ProseMirrorJSON = req.kind === 'image'
          ? { type: 'image', attrs: { attachmentId, title: '', caption: '', alt: '' } }
          : { type: 'audioNote', attrs: { attachmentId, title: '', caption: '', duration: req.duration ?? 0, peaks: req.peaks ?? null } };
        await deps.captureBlock(req.dest, req.name, block);
        return { id: req.id, ok: true };
      }
      case 'open':
        deps.openObject(req.objectId);
        return { id: req.id, ok: true };
    }
  } catch (e) {
    return { id: req.id, error: e instanceof Error ? e.message : String(e) };
  }
}
