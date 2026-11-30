import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { ImageView } from '../../components/doc-editor/media/ImageView';
import { AudioNoteView } from '../../components/doc-editor/media/AudioNoteView';
import { addPendingFile } from '../media/pending';
import { MeetingRecordingNode } from './MeetingRecordingNode';

/** Attrs shared by media blocks: the saved file (or a pasted/dropped one still being
 *  saved) plus an optional name and description, both searchable (docPlainText). */
const mediaAttrs = {
  attachmentId: { default: null },
  title: { default: '' },
  caption: { default: '' },
  // Transient: set on paste/drop, cleared by the view once the file is saved.
  pendingId: { default: null, rendered: false },
};

/** Image block (atom). No attachment yet → the view offers "choose / paste / drop". */
export const ImageNode = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: () => ({ ...mediaAttrs, alt: { default: '' } }),
  parseHTML: () => [{ tag: 'figure[data-image]' }],
  renderHTML: ({ HTMLAttributes }) => ['figure', mergeAttributes(HTMLAttributes, { 'data-image': '' })],
  addNodeView: () => ReactNodeViewRenderer(ImageView),
});

/** Audio note (atom): recorded in place or imported. `peaks` feed the waveform without decoding again. */
export const AudioNoteNode = Node.create({
  name: 'audioNote',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: () => ({ ...mediaAttrs, duration: { default: 0 }, peaks: { default: null } }),
  parseHTML: () => [{ tag: 'div[data-audio-note]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-audio-note': '' })],
  addNodeView: () => ReactNodeViewRenderer(AudioNoteView),
});

const kindOf = (file: File) => (file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audioNote' : null);

/** Insert one media block per image/audio file at `pos` (or the selection). False if none qualified. */
function insertFiles(view: EditorView, files: File[], pos?: number): boolean {
  const nodes = files.flatMap((file) => {
    const type = kindOf(file);
    return type ? [view.state.schema.nodes[type].create({ pendingId: addPendingFile(file) })] : [];
  });
  if (!nodes.length) return false;
  const tr = pos == null ? view.state.tr.replaceSelectionWith(nodes[0]) : view.state.tr.insert(pos, nodes[0]);
  const at = tr.mapping.map(pos ?? view.state.selection.from);
  if (nodes.length > 1) tr.insert(at, nodes.slice(1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Paste a screenshot / drop a file from Finder → image or audio block. */
export const MediaDrop = Extension.create({
  name: 'mediaDrop',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handlePaste: (view, event) => insertFiles(view, [...(event.clipboardData?.files ?? [])]),
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false; // a block being moved inside the doc
          const files = [...(event.dataTransfer?.files ?? [])];
          const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
          if (!files.length || !hit) return false;
          // Drop between blocks: after the block under the pointer.
          const $pos = view.state.doc.resolve(hit.pos);
          return insertFiles(view, files, $pos.depth ? $pos.after(1) : hit.pos);
        },
      },
    }),
  ],
});

export const MEDIA_NODES = [ImageNode, AudioNoteNode, MeetingRecordingNode, MediaDrop];
