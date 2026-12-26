import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2 } from 'lucide-react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Image as ImageIcon } from '../../../lib/icons/ui';
import { useWorkspaceStoreApi } from '../../../stores/WorkspaceContext';
import { checkAttachment } from '../../../lib/media/media';
import { takePendingFile } from '../../../lib/media/pending';
import { primeAttachmentUrl, useAttachmentUrl } from './useAttachmentUrl';
import { MediaMeta } from './MediaMeta';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { ImageViewer } from './ImageViewer';
import { EmptyState } from '../../ui/EmptyState';

/**
 * Image block. Empty → "choose a file, or paste / drop one"; a pasted/dropped
 * file (pendingId) is saved on mount, shown from a local preview meanwhile.
 */
export function ImageView({ node, updateAttributes }: NodeViewProps): ReactElement {
  const store = useWorkspaceStoreApi();
  const attachmentId = node.attrs.attachmentId as string | null;
  const pendingId = node.attrs.pendingId as string | null;
  const alt = (node.attrs.alt as string) || '';
  const title = (node.attrs.title as string) || '';
  const caption = (node.attrs.caption as string) || '';
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [opened, setOpened] = useState<HTMLImageElement | null>(null);
  const saved = useAttachmentUrl(attachmentId);

  const save = useCallback(async (file: File) => {
    const problem = checkAttachment(file, 'image');
    if (problem) { setError(problem); return; }
    setError(null);
    const local = URL.createObjectURL(file);
    setPreview(local);
    try {
      const id = await store.getState().saveAttachment(file, file.name);
      primeAttachmentUrl(id, local);
      updateAttributes({ attachmentId: id, pendingId: null, alt: alt || file.name.replace(/\.[^.]+$/, '') });
    } catch {
      setPreview(null);
      setError("Couldn't save the image. Try again.");
    }
  }, [store, updateAttributes, alt]);

  useEffect(() => {
    const file = takePendingFile(pendingId);
    // next microtask: saving sets state, which must not happen synchronously in the effect
    if (file) queueMicrotask(() => void save(file));
  }, [pendingId, save]);

  const src = saved.status === 'ready' ? saved.url : preview;
  return (
    <NodeViewWrapper className="media-block" contentEditable={false}>
      {src ? (
        <figure className="media-figure">
          <div className="media-frame">
            <img ref={picture} className="media-image" src={src} alt={title || alt} draggable={false} onDoubleClick={(e) => setOpened(e.currentTarget)} />
            <IconButton label="Open image" size="sm" solid className="media-frame__open" onClick={() => setOpened(picture.current)}><Maximize2 /></IconButton>
          </div>
          {opened ? createPortal(<ImageViewer from={opened} onClose={() => setOpened(null)} />, document.body) : null}
          <MediaMeta kind="image" title={title} caption={caption} onChange={updateAttributes} />
        </figure>
      ) : attachmentId && saved.status === 'loading' ? (
        <div className="media-image media-image--loading" aria-label="Loading image" />
      ) : (
        <>
          <EmptyState framed icon={<ImageIcon />} title={attachmentId ? 'Image not found' : 'Add an image'}
            hint={error ?? 'Choose a file, or paste or drop one into the note.'}
            action={<Button variant="secondary" size="sm" onClick={() => input.current?.click()}>Choose image</Button>} />
          <input ref={input} type="file" accept="image/*" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void save(f); e.target.value = ''; }} />
        </>
      )}
    </NodeViewWrapper>
  );
}
