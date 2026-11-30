import type { ProseMirrorJSON } from '../../types/domain';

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

export function wikilinkNodeJSON(targetId: string, label: string): ProseMirrorJSON {
  return { type: 'wikilink', attrs: { targetId, label } };
}
