import { diff3Merge, diffComm, diffIndices } from 'node-diff3';
import type { ProseMirrorJSON } from '../../types/domain';
import { dedupeTodoIds } from '../editor/doc';
import { docSchema, withPlaceholders } from '../editor/unknownContent';
import { canonicalJson } from './canonical';

export interface DocMerge {
  doc: ProseMirrorJSON;
  /** True → `doc` is the remote version; the caller keeps local as a copy. */
  conflict: boolean;
}

/** One top-level block, or one item of a list block (so list items merge individually). */
interface Token {
  list: string | null;
  listAttrs?: ProseMirrorJSON['attrs'];
  node: ProseMirrorJSON;
}

const LIST_TYPES = new Set(['bulletList', 'orderedList', 'taskList']);

function tokenize(doc: ProseMirrorJSON): Token[] {
  return (doc.content ?? []).flatMap((node): Token[] =>
    LIST_TYPES.has(node.type)
      ? (node.content ?? []).map((item) => ({ list: node.type, listAttrs: node.attrs, node: item }))
      : [{ list: null, node }],
  );
}

const tokenId = (t: Token): string => canonicalJson({ l: t.list, a: t.listAttrs ?? null, n: t.node });

/** Both sides inserted at the same spot: common run once, then local's, then remote's. */
function unionInsert(local: string[], remote: string[]): string[] {
  return diffComm(local, remote).flatMap((part) =>
    part.common ? part.common : [...(part.buffer1 ?? []), ...(part.buffer2 ?? [])],
  );
}

interface Edit {
  start: number;
  end: number;
  content: string[];
}

function editsOf(base: string[], side: string[]): Edit[] {
  return diffIndices(base, side).map((h) => ({
    start: h.buffer1[0],
    end: h.buffer1[0] + h.buffer1[1],
    content: h.buffer2Content as string[],
  }));
}

/** Base ranges strictly overlap; touching ranges and equal-position insertions do not. */
const overlaps = (a: Edit, b: Edit): boolean => a.start < b.end && b.start < a.end;

/** Apply both sides' edits to `base` when no local edit overlaps a remote one. */
function applyBoth(base: string[], local: string[], remote: string[]): string[] | null {
  const a = editsOf(base, local);
  const b = editsOf(base, remote);
  if (a.some((x) => b.some((y) => overlaps(x, y)))) return null;
  const edits = [...a, ...b].sort((x, y) => x.start - y.start || x.end - x.start - (y.end - y.start));
  const out: string[] = [];
  let cursor = 0;
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i];
    out.push(...base.slice(cursor, e.start));
    const next = edits[i + 1];
    const bothInsert = next && e.start === e.end && next.start === e.start && next.end === next.start;
    if (bothInsert) {
      out.push(...unionInsert(e.content, next.content));
      i++;
    } else {
      out.push(...e.content);
    }
    cursor = e.end;
  }
  out.push(...base.slice(cursor));
  return out;
}

/** Merged token ids, or null when two sides edited the same region. */
function mergeIds(base: string[], local: string[], remote: string[]): string[] | null {
  const out: string[] = [];
  for (const hunk of diff3Merge(local, base, remote, { excludeFalseConflicts: true })) {
    if (hunk.ok) {
      out.push(...hunk.ok);
      continue;
    }
    const { a, o, b } = hunk.conflict!;
    const merged = o.length === 0 ? unionInsert(a, b) : applyBoth(o, a, b);
    if (merged === null) return null;
    out.push(...merged);
  }
  return out;
}

const sameAttrs = (x: Token, y: Token): boolean => canonicalJson(x.listAttrs ?? null) === canonicalJson(y.listAttrs ?? null);

function rebuild(tokens: Token[]): ProseMirrorJSON[] {
  const blocks: ProseMirrorJSON[] = [];
  let run: Token[] = [];
  const flush = () => {
    if (run.length === 0) return;
    blocks.push({ type: run[0].list!, attrs: run[0].listAttrs, content: run.map((t) => t.node) });
    run = [];
  };
  for (const t of tokens) {
    if (t.list !== null && t.list === run[0]?.list && sameAttrs(t, run[0])) {
      run.push(t);
      continue;
    }
    flush();
    if (t.list === null) blocks.push(t.node);
    else run = [t];
  }
  flush();
  return blocks;
}

function isSchemaValid(doc: ProseMirrorJSON): boolean {
  try {
    // What a newer Annoto wrote is valid: the editor keeps it as it is (unknownContent).
    docSchema().nodeFromJSON(withPlaceholders(doc)).check();
    return true;
  } catch {
    return false;
  }
}

/** Three-way merge of note bodies at block level. */
export function mergeDoc(base: ProseMirrorJSON | null, local: ProseMirrorJSON, remote: ProseMirrorJSON): DocMerge {
  const conflict: DocMerge = { doc: remote, conflict: true };
  const tokens = new Map<string, Token>();
  const ids = (d: ProseMirrorJSON | null): string[] =>
    d === null
      ? []
      : tokenize(d).map((t) => {
          const id = tokenId(t);
          if (!tokens.has(id)) tokens.set(id, t);
          return id;
        });
  const localIds = ids(local);
  const remoteIds = ids(remote);
  const merged = mergeIds(ids(base), localIds, remoteIds);
  if (merged === null) return conflict;

  const rebuilt: ProseMirrorJSON = { ...remote, content: rebuild(merged.map((id) => tokens.get(id)!)) };
  const finished = dedupeTodoIds(rebuilt, new Set()) ?? rebuilt;
  return isSchemaValid(finished) ? { doc: finished, conflict: false } : conflict;
}
