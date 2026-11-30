import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import type { ProseMirrorJSON } from '../../../types/domain';
import { asBlockColor, asBlockIcon, checklistProgress } from '../../../lib/editor/blocks/blockModel';
import { BlockHead } from './BlockIcon';
import { tint } from './blockGlyphs';

/** Checklist card: header (tile · name · done/total + bar) over a native task list. */
export function ChecklistView({ node, updateAttributes }: NodeViewProps) {
  const color = asBlockColor(node.attrs.color, 'indigo');
  const { done, total } = checklistProgress(node.toJSON() as ProseMirrorJSON);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const full = total > 0 && done === total;
  return (
    <NodeViewWrapper className="bk bk--checklist" style={tint(color)} data-checklist="">
      <BlockHead kind="Checklist" name={String(node.attrs.name ?? '')} icon={asBlockIcon(node.attrs.icon, 'list')}
        color={color} onChange={updateAttributes}>
        <span className="bk__meta" aria-label={`${done} of ${total} done`}>
          <span className={full ? 'bk-goal' : ''}>{done}/{total}</span>
          <span className={`bk-prog${full ? ' full' : ''}`} aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
        </span>
      </BlockHead>
      <NodeViewContent className="bk__b bk-cl" />
    </NodeViewWrapper>
  );
}
