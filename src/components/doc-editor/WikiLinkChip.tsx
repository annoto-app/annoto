import type { ReactElement } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { useNav } from '../../stores/NavContext';

/**
 * React NodeView for the inline `wikilink` node. Renders a store-connected
 * {@link ObjectRefChip} (title/type/color resolved by `targetId`, so a rename
 * shows at once; an `alias` replaces the title; click → `selectObject`;
 * dangling → neutral "Missing"). `contentEditable={false}` so
 * the chip is an atomic, non-editable inline island in the document.
 */
export function WikiLinkChip({ node }: NodeViewProps): ReactElement {
  const { openTarget } = useNav();
  const targetId = (node.attrs.targetId as string | null) ?? '';
  const alias = (node.attrs.alias as string | null | undefined) ?? null;

  return (
    <NodeViewWrapper as="span" className="wikilink-chip" contentEditable={false}>
      <ObjectRefChip
        objectId={targetId}
        variant="inline"
        alias={alias}
        onSelect={(id) => openTarget({ kind: 'object', objectId: id })}
      />
    </NodeViewWrapper>
  );
}
