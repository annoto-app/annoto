import { Extension, type CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { NodeView, NodeViewConstructor } from '@tiptap/pm/view';
import { dsIconElement } from '../icons/dsIconDom';
import type { DsIconName } from '../icons/dsIcons';

// A callout is a quote with a kind, not a block of its own: Enter, Backspace and "Turn into" work as in a quote, and
// an older Annoto shows a quote where it would show a placeholder for a block it does not know.

export const CALLOUT_KINDS = ['note', 'attention', 'confirm'] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

const LOOK: Record<CalloutKind, { label: string; icon: DsIconName }> = {
  note: { label: 'Note', icon: 'Info' },
  attention: { label: 'Attention', icon: 'Warning' },
  confirm: { label: 'To confirm', icon: 'Question' },
};
const ICON_SIZE = 18;

const isKind = (value: unknown): value is CalloutKind => CALLOUT_KINDS.includes(value as CalloutKind);

/** The kind a quote is drawn as: null for a plain quote, a note for a kind from a newer Annoto. */
export function calloutKind(attrs: Record<string, unknown> | null | undefined): CalloutKind | null {
  if (!attrs?.callout) return null;
  return isKind(attrs.callout) ? attrs.callout : 'note';
}

export const calloutLabel = (kind: CalloutKind): string => LOOK[kind].label;

/** What Obsidian and GitHub call it in Markdown: `> [!warning]`. */
export const CALLOUT_NAMES: Record<CalloutKind, string> = { note: 'note', attention: 'warning', confirm: 'question' };
const ATTENTION_NAMES = ['warning', 'caution', 'attention', 'important', 'danger', 'error', 'failure', 'fail', 'missing', 'bug'];
const CONFIRM_NAMES = ['question', 'help', 'faq', 'confirm'];

/** The kind for another app's name (`> [!tip]`): null for a quotation, a note for a name with no kind here. */
export function calloutNamed(name: string): CalloutKind | null {
  const known = name.toLowerCase();
  if (known === 'quote' || known === 'cite') return null;
  if (ATTENTION_NAMES.includes(known)) return 'attention';
  return CONFIRM_NAMES.includes(known) ? 'confirm' : 'note';
}

/** A command: the quote or callout at the caret takes this kind; lines in neither are wrapped in one. */
export const setCallout = (kind: CalloutKind) => ({ tr, commands, dispatch }: CommandProps): boolean => {
  const { $from } = tr.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name !== 'blockquote') continue;
    if (dispatch) tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, callout: kind });
    return true;
  }
  return commands.wrapIn('blockquote', { callout: kind });
};

/** The callout's box: an icon that changes its kind, then its lines. */
function drawCallout(first: PMNode, view: Parameters<NodeViewConstructor>[1], getPos: () => number | undefined): NodeView {
  const dom = document.createElement('blockquote');
  const button = document.createElement('button');
  const contentDOM = document.createElement('div');
  button.type = 'button';
  button.className = 'callout__kind';
  button.contentEditable = 'false';
  button.tabIndex = -1; // the kinds are in the / menu too
  dom.setAttribute('role', 'note');
  dom.append(button, contentDOM);

  let kind: CalloutKind;
  const draw = (node: PMNode) => {
    kind = calloutKind(node.attrs)!;
    const { label, icon } = LOOK[kind];
    dom.dataset.callout = kind;
    dom.setAttribute('aria-label', label);
    button.setAttribute('aria-label', `${label}: change kind`);
    button.dataset.tooltip = `${label}: change kind`;
    button.replaceChildren(dsIconElement(icon, ICON_SIZE));
  };
  draw(first);

  button.addEventListener('mousedown', (e) => e.preventDefault()); // the caret stays where it is
  button.addEventListener('click', () => {
    const pos = getPos();
    const node = pos === undefined ? null : view.state.doc.nodeAt(pos);
    if (pos === undefined || !node || !view.editable) return;
    const next = CALLOUT_KINDS[(CALLOUT_KINDS.indexOf(kind) + 1) % CALLOUT_KINDS.length];
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, callout: next }));
  });

  return {
    dom,
    contentDOM,
    update(node) {
      if (node.type !== first.type || !calloutKind(node.attrs)) return false;
      draw(node);
      return true;
    },
    ignoreMutation: (mutation) => button.contains(mutation.target),
  };
}

export const Callout = Extension.create({
  name: 'callout',
  addGlobalAttributes() {
    return [{
      types: ['blockquote'],
      attributes: {
        callout: {
          default: null,
          parseHTML: (el) => (isKind(el.dataset.callout) ? el.dataset.callout : null),
          renderHTML: (attrs) => (attrs.callout ? { 'data-callout': calloutKind(attrs) } : {}),
        },
      },
    }];
  },
  addProseMirrorPlugins() {
    // Without a view of its own, a plain quote is drawn by the editor as before: its type only asks for one.
    const blockquote = ((node, view, getPos) => (calloutKind(node.attrs) ? drawCallout(node, view, getPos) : undefined)) as NodeViewConstructor;
    return [new Plugin({ key: new PluginKey('callout'), props: { nodeViews: { blockquote } } })];
  },
});
