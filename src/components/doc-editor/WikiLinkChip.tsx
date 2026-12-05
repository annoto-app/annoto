import type { ReactElement } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { GoneObjectChip } from '../object-chip/GoneObjectChip';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';

/**
 * React NodeView for the inline `wikilink` node. Renders a store-connected
 * {@link ObjectRefChip} (title/type/color resolved by `targetId`, so a rename
 * shows at once; an `alias` replaces the title; click → `selectObject`). A target
 * that is gone reads like a property chip naming it: its title, "In Trash" and
 * Restore while it is in the Trash, "Deleted" after. `contentEditable={false}` so
 * the chip is an atomic, non-editable inline island in the document.
 */
export function WikiLinkChip({ node }: NodeViewProps): ReactElement {
  const { openTarget } = useNav();
  const targetId = (node.attrs.targetId as string | null) ?? '';
  const alias = (node.attrs.alias as string | null | undefined) ?? null;
  const exists = useWorkspaceSelector((s) => s.objects.some((o) => o.id === targetId));
  const trashed = useWorkspaceSelector((s) => s.trash.find((e) => e.id === targetId));
  const restoreObject = useWorkspaceSelector((s) => s.restoreObject);

  if (!exists) {
    return (
      // nowrap keeps the chip, "In Trash" and Restore together (the wrapper sets white-space inline).
      <NodeViewWrapper as="span" className="wikilink-chip wikilink-chip--gone" contentEditable={false} style={{ whiteSpace: 'nowrap' }}>
        <GoneObjectChip entry={trashed} onRestore={(id) => void restoreObject(id)} />
      </NodeViewWrapper>
    );
  }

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
