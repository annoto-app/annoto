import type { ProseMirrorJSON } from '../../types/domain';
import { objectLabel } from '../objectLabel';

/**
 * Extract link edges from a ProseMirror document. Collects:
 * - `wikilink` inline nodes with targetId attribute
 * - `objectEmbed` block nodes with objectId attribute
 *
 * Object embeds count as link edges; backlinks list the embedding page.
 */
export function extractLinkEdges(doc: ProseMirrorJSON | null | undefined): string[] {
  const out = new Set<string>();
  function walk(node: ProseMirrorJSON | undefined) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'wikilink') {
      const id = (node.attrs as { targetId?: unknown } | undefined)?.targetId;
      if (typeof id === 'string' && id.length > 0) out.add(id);
    }
    if (node.type === 'objectEmbed') {
      const id = (node.attrs as { objectId?: unknown } | undefined)?.objectId;
      if (typeof id === 'string' && id.length > 0) out.add(id);
    }
    for (const child of node.content ?? []) walk(child);
  }
  walk(doc ?? undefined);
  return [...out];
}

/** @deprecated Use {@link extractLinkEdges} instead. */
export const extractWikilinks = extractLinkEdges;

export function wikilinkNodeJSON(targetId: string, label: string, alias: string | null = null): ProseMirrorJSON {
  return { type: 'wikilink', attrs: alias ? { targetId, label, alias } : { targetId, label } };
}

/** An object's current title by id; undefined when the object is not here. */
export type TitleOf = (id: string) => string | undefined;

export function titleLookup(objects: readonly { id: string; title: string }[]): TitleOf {
  const titles = new Map(objects.map((o) => [o.id, o.title]));
  return (id) => titles.get(id);
}

/**
 * The text a wikilink shows: its alias, else its target's title now, else the label it was saved with (a target
 * not here). The chip resolves the same way at render (WikiLinkChip), so a rename shows everywhere at once.
 */
export function wikilinkText(attrs: Record<string, unknown> | undefined, titleOf: TitleOf): string {
  const alias = attrs?.alias;
  if (typeof alias === 'string' && alias) return alias;
  const title = typeof attrs?.targetId === 'string' ? titleOf(attrs.targetId) : undefined;
  return title === undefined ? String(attrs?.label ?? '') : objectLabel(title);
}

/**
 * A copy of `doc` whose wikilink labels are the text each link shows now (wikilinkText). Stored labels are not
 * rewritten on a rename: text read from a doc (search, backlink snippets, tasks, MCP) goes through this instead.
 * Untouched subtrees are shared, and a doc with nothing to refresh comes back as is.
 */
export function withLiveLabels(doc: ProseMirrorJSON, titleOf: TitleOf): ProseMirrorJSON {
  if (doc.type === 'wikilink') {
    const label = wikilinkText(doc.attrs, titleOf);
    return label === doc.attrs?.label ? doc : { ...doc, attrs: { ...doc.attrs, label } };
  }
  if (!doc.content) return doc;
  const content = doc.content.map((child) => withLiveLabels(child, titleOf));
  return content.every((c, i) => c === doc.content![i]) ? doc : { ...doc, content };
}

/** `Title|alias` typed after `[[` or `@`: what to search for, and the text the link shows (null: its title). */
export function splitAlias(query: string): { search: string; alias: string | null } {
  const bar = query.indexOf('|');
  if (bar < 0) return { search: query, alias: null };
  const alias = query.slice(bar + 1).trim();
  return { search: query.slice(0, bar), alias: alias || null };
}
