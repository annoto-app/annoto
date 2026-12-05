import { getSchema } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import type { ProseMirrorJSON } from '../../types/domain';
import { richDocExtensions } from './extensions';
import { UNKNOWN_ATTRS, UNKNOWN_BLOCK, UNKNOWN_INLINE, UNKNOWN_MARK } from './UnknownNodes';

// A note may hold what a newer Annoto wrote: a node, mark or attribute this version does not know. ProseMirror
// refuses such a doc and the editor would open it empty, so an edit would save the note without it. The editor gets
// toEditorDoc's version instead, where all of it waits in placeholders (UnknownNodes.ts), and fromEditorDoc gives
// back exactly what was there, around the person's edits.

type Json = ProseMirrorJSON;
type JsonMark = NonNullable<Json['marks']>[number];
type Attrs = Record<string, unknown>;

let schema: Schema | null = null;
/** The single-document editor's schema (names and attributes only matter here). */
export function docSchema(): Schema {
  schema ??= getSchema(richDocExtensions(''));
  return schema;
}

/** `attrs` split into what `known` defines and the rest; `unknownAttrs` holds the rest when there is any. */
function splitAttrs(attrs: Attrs | null | undefined, known: Attrs): Attrs | undefined {
  if (!attrs) return undefined;
  const kept: Attrs = {};
  const unknown: Attrs = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (Object.hasOwn(known, key)) kept[key] = value;
    else unknown[key] = value;
  }
  return Object.keys(unknown).length ? { ...kept, [UNKNOWN_ATTRS]: unknown } : kept;
}

/** The type `name` names in `types`; undefined for any other name, also one an object inherits ("constructor"). */
const typeIn = <T>(types: Record<string, T>, name: string): T | undefined => (Object.hasOwn(types, name) ? types[name] : undefined);

function markIn(mark: JsonMark, s: Schema): JsonMark {
  const type = typeIn(s.marks, mark.type);
  if (!type || mark.type === UNKNOWN_MARK) return { type: UNKNOWN_MARK, attrs: { raw: mark } };
  const attrs = splitAttrs(mark.attrs, type.spec.attrs ?? {});
  return attrs ? { ...mark, attrs } : mark;
}

function nodeIn(node: Json, s: Schema, inline: boolean): Json {
  const type = typeIn(s.nodes, node.type);
  // A placeholder's own name from a doc counts as unknown too, so nobody's JSON is ever taken for one.
  if (!type || node.type === UNKNOWN_BLOCK || node.type === UNKNOWN_INLINE) {
    return { type: inline ? UNKNOWN_INLINE : UNKNOWN_BLOCK, attrs: { raw: node } };
  }
  const attrs = splitAttrs(node.attrs, type.spec.attrs ?? {});
  return {
    ...node,
    ...(attrs && { attrs }),
    ...(node.marks && { marks: node.marks.map((m) => markIn(m, s)) }),
    ...(node.content && { content: node.content.map((c) => nodeIn(c, s, type.inlineContent)) }),
  };
}

/** `node` with every node, mark and attribute `s` does not know in a placeholder; known nodes stay where they are,
 *  even where `s` does not allow them. */
export function withPlaceholders(node: Json, s: Schema = docSchema()): Json {
  return nodeIn(node, s, false);
}

/** True when `block` is a valid top-level block of `s`'s docs. */
function fits(block: Json, s: Schema): boolean {
  try {
    s.nodeFromJSON({ type: 'doc', content: [block] }).check();
    return true;
  } catch {
    return false;
  }
}

/** `doc` for the editor: every unknown node, mark and attribute in a placeholder. A top-level block that still does
 *  not fit (a known node somewhere this version does not allow it) becomes one placeholder as a whole. */
export function toEditorDoc(doc: Json, s: Schema = docSchema()): Json {
  const { content: _content, ...root } = withPlaceholders({ ...doc, content: [] }, s);
  return {
    ...root,
    ...(doc.content && {
      content: doc.content.map((block) => {
        const converted = nodeIn(block, s, false);
        return fits(converted, s) ? converted : { type: UNKNOWN_BLOCK, attrs: { raw: block } };
      }),
    }),
  };
}

/** `attrs` without `unknownAttrs`, with what it held back in; undefined when nothing is left. A pasted `unknownAttrs`
 *  can name an attribute this version knows: the known value wins, so a paste never sets one around its checks. */
function joinAttrs(attrs: Attrs | undefined): Attrs | undefined {
  if (!attrs || !Object.hasOwn(attrs, UNKNOWN_ATTRS)) return attrs;
  const { [UNKNOWN_ATTRS]: unknown, ...known } = attrs;
  const extra = Object.entries((unknown as Attrs | null) ?? {}).filter(([key]) => !Object.hasOwn(known, key));
  const joined = { ...known, ...Object.fromEntries(extra) };
  return Object.keys(joined).length ? joined : undefined;
}

/** A placeholder's original JSON; null for one without (nothing to give back). */
const rawOf = <T>(attrs: Attrs | undefined): T | null => (attrs?.raw ?? null) as T | null;

function markOut(mark: JsonMark): JsonMark | null {
  if (mark.type === UNKNOWN_MARK) return rawOf<JsonMark>(mark.attrs);
  const { attrs: _attrs, ...rest } = mark;
  const attrs = joinAttrs(mark.attrs);
  return attrs ? { ...rest, attrs } : rest;
}

function nodeOut(node: Json): Json | null {
  if (node.type === UNKNOWN_BLOCK || node.type === UNKNOWN_INLINE) return rawOf<Json>(node.attrs);
  const { attrs: _attrs, ...rest } = node;
  const attrs = joinAttrs(node.attrs);
  return {
    ...rest,
    ...(attrs && { attrs }),
    ...(node.marks && { marks: node.marks.flatMap((m) => markOut(m) ?? []) }),
    ...(node.content && { content: node.content.flatMap((c) => nodeOut(c) ?? []) }),
  };
}

/** The editor's doc as stored: each placeholder's original JSON back in its place, unchanged. */
export function fromEditorDoc(doc: Json): Json {
  return nodeOut(doc) ?? doc;
}
