import type { ProseMirrorJSON } from '../../types/domain';

/** A ProseMirror node: a string type, string text, object attrs, and node-shaped marks and content. */
export const isNodeShape = (v: unknown): v is ProseMirrorJSON => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const n = v as Record<string, unknown>;
  return (
    typeof n.type === 'string' &&
    (n.text === undefined || typeof n.text === 'string') &&
    (n.attrs === undefined || n.attrs === null || (typeof n.attrs === 'object' && !Array.isArray(n.attrs))) &&
    (n.marks === undefined || (Array.isArray(n.marks) && n.marks.every(isNodeShape))) &&
    (n.content === undefined || (Array.isArray(n.content) && n.content.every(isNodeShape)))
  );
};

/** A ProseMirror doc every walker in Annoto can read: a `doc` node whose nodes all have a string type and array
 *  content. A doc that fails this (a damaged row, another program's write) must never reach a walker: one throw at
 *  boot (migrations' heals) would stop the app on every device. */
export function isDocShape(v: unknown): v is ProseMirrorJSON {
  return isNodeShape(v) && v.type === 'doc';
}

/** The doc in `text`, or null when it is not JSON or not doc-shaped. */
export function parseDoc(text: unknown): ProseMirrorJSON | null {
  if (typeof text !== 'string') return null;
  try {
    const v: unknown = JSON.parse(text);
    return isDocShape(v) ? v : null;
  } catch {
    return null;
  }
}
