import type { BlockContent, ProseMirrorJSON } from '../../types/domain';

export function emptyDoc(): ProseMirrorJSON {
  return { type: 'doc', content: [{ type: 'paragraph' }] };
}

export function paragraphDoc(text: string): ProseMirrorJSON {
  const paragraph: ProseMirrorJSON = text
    ? { type: 'paragraph', content: [{ type: 'text', text }] }
    : { type: 'paragraph' };
  return { type: 'doc', content: [paragraph] };
}

function isProseMirrorDoc(v: unknown): v is ProseMirrorJSON {
  return typeof v === 'object' && v !== null && (v as { type?: unknown }).type === 'doc';
}

export function readContent(raw: unknown): BlockContent {
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if (isProseMirrorDoc(obj.doc)) {
      const content: BlockContent = { doc: obj.doc as ProseMirrorJSON };
      if (obj.attrs && typeof obj.attrs === 'object') {
        content.attrs = obj.attrs as BlockContent['attrs'];
      }
      return content;
    }
    if (typeof obj.text === 'string') {
      return { doc: paragraphDoc(obj.text) };
    }
  }
  return { doc: emptyDoc() };
}

/**
 * Plain text of a doc, one line per top-level block. Emits inline `wikilink`
 * label text (GH #40) so search/extraction never silently drops it. The
 * canonical, search-indexing extractor is `docPlainText` in `./doc`; this
 * walker is kept consistent with it (both emit `node.attrs.label` for
 * wikilinks). `doc.ts` already imports from this module, so we inline the
 * single divergent node here rather than introduce an import cycle.
 */
export function docToPlainText(doc: ProseMirrorJSON): string {
  function block(node: ProseMirrorJSON): string {
    if (node.type === 'text') return node.text ?? '';
    if (node.type === 'wikilink') return String(node.attrs?.label ?? '');
    return (node.content ?? []).map(block).join('');
  }
  const blocks = doc.content ?? [];
  return blocks.map(block).join('\n');
}
