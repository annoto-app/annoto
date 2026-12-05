import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import Link from '@tiptap/extension-link';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
import { ReactNodeViewRenderer, type Extensions } from '@tiptap/react';
import { WikiLink } from './WikiLinkNode';
import { TaskItemWithId } from './TaskItemId';
import { QueryEmbedNode } from './QueryEmbedNode';
import { ObjectEmbedNode } from './ObjectEmbedNode';
import { DueDate } from './DueDateNode';
import { TodoRepeat } from './TodoRepeat';
import { HeadingIconAttr } from './HeadingIcon';
import { BLOCK_NODES } from './blocks/BlockNodes';
import { BlockKeymap, CardClicks } from './blockOps';
import { MEDIA_NODES } from './MediaNodes';
import { TABLE_NODES } from './TableNodes';
import { ToggleNode } from './ToggleNode';
import { MarkdownPaste } from './markdown/markdownPaste';
import { UNKNOWN_CONTENT } from './UnknownNodes';
import { WikiLinkChip } from '../../components/doc-editor/WikiLinkChip';

/**
 * `WikiLink` with a React NodeView rendering an inline ObjectChip. Defined here
 * (not on the shared `WikiLink` node) so the legacy block editor keeps the
 * plain `<span>` rendering — only the single-document editor gets the chip.
 */
const WikiLinkWithChip = WikiLink.extend({
  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkChip);
  },
});

/**
 * Extensions for the single-document editor (`DocEditor`). Unlike
 * {@link richTextExtensions} (per-block, most structural nodes disabled), this
 * enables the full set of native block nodes — heading 1-3, bullet/ordered
 * lists, blockquote, horizontalRule — plus task lists, a lowlight code block,
 * and the custom WikiLink inline node. `QueryEmbed` and `ObjectEmbed` (block
 * atoms) are appended. Slash/`[[` Suggestions are in later tasks.
 */
export function richDocExtensions(placeholder: string): Extensions {
  const lowlight = createLowlight(common);
  return [
    // codeBlock off → replaced by CodeBlockLowlight; heading/lists/quote/hr stay ON.
    // link off → the Link below is the one configured (StarterKit v3 bundles its own).
    StarterKit.configure({ codeBlock: false, link: false, heading: { levels: [1, 2, 3] }, dropcursor: { color: 'var(--accent)', width: 2 } }),
    CodeBlockLowlight.configure({ lowlight }),
    TaskList,
    TaskItemWithId.configure({ nested: true }),
    TodoRepeat,
    Link.configure({ openOnClick: false }),
    Highlight,
    // Empty todos (e.g. a template's Focus slots) always show a hint, not only at
    // the cursor; other nodes keep the single first-line placeholder via CSS.
    Placeholder.configure({
      includeChildren: true,
      showOnlyCurrent: false,
      placeholder: ({ editor, pos }) => {
        const $pos = editor.state.doc.resolve(pos);
        if ($pos.parent.type.name === 'toggle' && $pos.index() === 0) return 'Toggle';
        return $pos.parent.type.name === 'taskItem' ? 'To-do' : placeholder;
      },
    }),
    WikiLinkWithChip,
    QueryEmbedNode,
    ObjectEmbedNode,
    DueDate,
    HeadingIconAttr,
    BlockKeymap,
    CardClicks,
    ...BLOCK_NODES,
    ...MEDIA_NODES,
    ...TABLE_NODES,
    ToggleNode,
    MarkdownPaste,
    // Last: what a newer Annoto wrote and this one does not know (unknownContent.ts).
    ...UNKNOWN_CONTENT,
  ];
}
