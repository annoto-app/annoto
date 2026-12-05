import type { Node as PMNode } from '@tiptap/pm/model';

// This device's folds, per note, in localStorage: which headings are folded and which toggles are open. A block is
// named by its kind, a hash of its words and which of the same it is, so the name survives edits elsewhere in the
// note (also ones synced from another device) and the store keeps no note text.

const STORE_KEY = 'annoto-folds';

/** A short hash of a block's words. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** The name of a heading (its level and words) or a toggle (its first line), without the "which of the same". */
function baseName(node: PMNode): string | null {
  if (node.type.name === 'heading') return `${String(node.attrs.level)}:${hashOf(node.textContent)}`;
  if (node.type.name === 'toggle') return `t:${hashOf(node.firstChild?.textContent ?? '')}`;
  return null;
}

/** Every heading and toggle in `doc` with its name. */
export function blockNames(doc: PMNode): { pos: number; name: string }[] {
  const seen = new Map<string, number>();
  const out: { pos: number; name: string }[] = [];
  doc.descendants((node, pos) => {
    const base = baseName(node);
    if (base === null) return !node.isTextblock;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ pos, name: `${base}:${n}` });
    return node.type.name !== 'heading';
  });
  return out;
}

/** The names of the blocks at `positions`. */
export function namesAt(doc: PMNode, positions: readonly number[]): string[] {
  return blockNames(doc).filter((b) => positions.includes(b.pos)).map((b) => b.name);
}

function readStore(): Record<string, string[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    // The storage is not trusted: only lists of strings.
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => Array.isArray(v) && v.every((s) => typeof s === 'string'))) as Record<string, string[]>;
  } catch {
    return {};
  }
}

/** The positions in `doc` of the blocks this device remembers as folded (headings) or open (toggles) in `noteId`. */
export function readFolds(noteId: string, doc: PMNode): number[] {
  const names = new Set(readStore()[noteId] ?? []);
  return blockNames(doc).filter((b) => names.has(b.name)).map((b) => b.pos);
}

/** Remembers `names` for `noteId` on this device; a note with none leaves the store. */
export function writeFolds(noteId: string, names: string[]): void {
  const { [noteId]: _old, ...rest } = readStore();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(names.length ? { ...rest, [noteId]: names } : rest));
  } catch {
    /* storage blocked: the folds last until the note closes */
  }
}
