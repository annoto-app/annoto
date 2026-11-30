import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import type { ProseMirrorJSON } from '../../../types/domain';
import { ChecklistView } from '../../../components/doc-editor/blocks/ChecklistView';
import { DecisionView } from '../../../components/doc-editor/blocks/DecisionView';
import { TrackerView } from '../../../components/doc-editor/blocks/TrackerView';
import { LinkPreviewView } from '../../../components/doc-editor/blocks/LinkPreviewView';

/**
 * Note blocks — named cards with an icon tile (see design: daily-redesign/Blocks).
 * - checklist:   a card around a native taskList, so its todos stay real tasks
 * - decision / tracker / linkPreview: atoms whose data lives in attrs
 * All attrs serialise to one `data-block` JSON attribute for the HTML fallback.
 */

type Attrs = Record<string, unknown>;
const look = (name: string, icon: string, color: string): Attrs => ({
  name: { default: name }, icon: { default: icon }, color: { default: color },
});

/** Round-trip every attr through a single data-block JSON attribute. */
function dataBlock(tag: string, defaults: Attrs) {
  return {
    parseHTML: () => [{
      tag: `div[data-${tag}]`,
      getAttrs: (el: HTMLElement) => {
        try { return JSON.parse(el.getAttribute('data-block') ?? '{}') as Attrs; } catch { return {}; }
      },
    }],
    attrs: () => Object.fromEntries(
      Object.entries(defaults).map(([k, v]) => [k, { ...(v as object), rendered: false }]),
    ),
    render: (attrs: Attrs) => ({ [`data-${tag}`]: '', 'data-block': JSON.stringify(attrs) }),
  };
}

const checklistBlock = dataBlock('checklist', look('Checklist', 'list', 'indigo'));
export const ChecklistNode = Node.create({
  name: 'checklist',
  group: 'block',
  content: 'taskList',
  defining: true,
  isolating: true,
  addAttributes: checklistBlock.attrs,
  parseHTML: checklistBlock.parseHTML,
  renderHTML: ({ node }) => ['div', mergeAttributes(checklistBlock.render(node.attrs)), 0],
  addNodeView: () => ReactNodeViewRenderer(ChecklistView),
  addKeyboardShortcuts() {
    return {
      // Enter on an empty LAST top-level item exits the card (like leaving a
      // list): drop the item, continue in a paragraph right below the checklist.
      // The schema needs one item, so a lone empty item stays and we just exit.
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty) return false;
        let item = -1;
        let card = -1;
        for (let d = $from.depth; d > 0; d--) {
          const name = $from.node(d).type.name;
          if (item < 0 && name === 'taskItem') item = d;
          if (name === 'checklist') { card = d; break; }
        }
        if (item < 0 || card < 0 || item !== card + 2) return false; // nested items: default Enter
        const list = $from.node(item - 1);
        const isLast = $from.index(item - 1) === list.childCount - 1;
        if (!isLast || $from.node(item).textContent !== '' || $from.node(item).childCount > 1) return false;
        return editor.commands.command(({ tr, dispatch }) => {
          const cardEnd = $from.after(card);
          tr.insert(cardEnd, editor.schema.nodes.paragraph.create());
          let para = cardEnd;
          if (list.childCount > 1) {
            const from = $from.before(item);
            const to = $from.after(item);
            tr.delete(from, to);
            para -= to - from;
          }
          if (dispatch) tr.setSelection(TextSelection.create(tr.doc, para + 1)).scrollIntoView();
          return true;
        });
      },
    };
  },
});

const decisionDefaults: Attrs = { ...look('Decision', 'scale', 'violet'), options: { default: [] }, chosen: { default: null }, why: { default: '' } };
const decisionBlock = dataBlock('decision', decisionDefaults);
export const DecisionNode = Node.create({
  name: 'decision',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: decisionBlock.attrs,
  parseHTML: decisionBlock.parseHTML,
  renderHTML: ({ node }) => ['div', mergeAttributes(decisionBlock.render(node.attrs))],
  addNodeView: () => ReactNodeViewRenderer(DecisionView),
});

const trackerDefaults: Attrs = { ...look('Tracker', 'drop', 'blue'), value: { default: 0 }, goal: { default: 8 } };
const trackerBlock = dataBlock('tracker', trackerDefaults);
export const TrackerNode = Node.create({
  name: 'tracker',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: trackerBlock.attrs,
  parseHTML: trackerBlock.parseHTML,
  renderHTML: ({ node }) => ['div', mergeAttributes(trackerBlock.render(node.attrs))],
  addNodeView: () => ReactNodeViewRenderer(TrackerView),
});

const linkDefaults: Attrs = { url: { default: '' }, title: { default: '' }, desc: { default: '' }, icon: { default: 'globe' }, color: { default: 'blue' } };
const linkBlock = dataBlock('link-preview', linkDefaults);
export const LinkPreviewNode = Node.create({
  name: 'linkPreview',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: linkBlock.attrs,
  parseHTML: linkBlock.parseHTML,
  renderHTML: ({ node }) => ['div', mergeAttributes(linkBlock.render(node.attrs))],
  addNodeView: () => ReactNodeViewRenderer(LinkPreviewView),
});

export const BLOCK_NODES = [ChecklistNode, DecisionNode, TrackerNode, LinkPreviewNode];

const emptyTodo = (): ProseMirrorJSON => ({ type: 'taskItem', attrs: { checked: false, state: 'open' }, content: [{ type: 'paragraph' }] });

/** Fresh block JSON for the slash menu. */
export const NEW_BLOCK: Record<'checklist' | 'decision' | 'tracker' | 'linkPreview', () => ProseMirrorJSON> = {
  checklist: () => ({ type: 'checklist', attrs: { name: 'Untitled checklist' }, content: [{ type: 'taskList', content: [emptyTodo()] }] }),
  decision: () => ({
    type: 'decision',
    attrs: {
      name: 'Untitled decision',
      options: [
        { id: 'a', title: 'Option A', pros: [''], cons: [''] },
        { id: 'b', title: 'Option B', pros: [''], cons: [''] },
      ],
    },
  }),
  tracker: () => ({ type: 'tracker', attrs: { name: 'New tracker', icon: 'target', color: 'teal', value: 0, goal: 5 } }),
  linkPreview: () => ({ type: 'linkPreview' }),
};
