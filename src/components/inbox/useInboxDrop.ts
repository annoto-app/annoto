import { useState, type DragEvent } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { mediaBlock, paragraph } from '../../lib/capture/blocks';
import { analyseAudio, checkAttachment } from '../../lib/media/media';
import { isWebLink } from '../../lib/webLink';
import { showToast } from '../toast/toastStore';

/** While something is dragged only the kinds of what it holds can be read, not what it is. */
const takes = (dt: DataTransfer) => dt.types.includes('Files') || dt.types.includes('text/uri-list');

/** The first address of a dragged link; comments in the list start with "#". */
const linkIn = (dt: DataTransfer) => dt.getData('text/uri-list').split(/\r?\n/).find((line) => isWebLink(line)) ?? null;

/** Lets files (images and audio) and web links be dropped here into the Inbox. `over`: one is being held above it. */
export function useInboxDrop() {
  const captureBlock = useWorkspaceSelector((s) => s.captureBlock);
  const saveAttachment = useWorkspaceSelector((s) => s.saveAttachment);
  const [over, setOver] = useState(false);

  async function addFile(file: File): Promise<void> {
    const kind = /^(image|audio)\//.exec(file.type)?.[1] as 'image' | 'audio' | undefined;
    if (!kind) throw new Error('Only images, audio files and web links can go in the Inbox.');
    const invalid = checkAttachment(file, kind);
    if (invalid) throw new Error(invalid);
    const sound = kind === 'audio' ? await analyseAudio(file, 0) : undefined;
    await captureBlock('inbox', file.name, mediaBlock(kind, await saveAttachment(file, file.name), sound));
  }

  async function add(files: File[], link: string | null): Promise<void> {
    const adds = files.length > 0
      ? files.map((file) => ({ name: file.name, run: () => addFile(file) }))
      : link ? [{ name: link, run: () => captureBlock('inbox', link, paragraph(link, link)) }] : [];
    const added: string[] = [];
    for (const { name, run } of adds) {
      try {
        await run();
        added.push(name);
      } catch (e) {
        showToast({ key: `inbox-drop:${name}`, tone: 'error', text: `Couldn't add “${name}”. ${e instanceof Error ? e.message : String(e)}` });
      }
    }
    if (added.length > 0) showToast({ key: 'inbox-drop', tone: 'done', text: `Added ${added.length === 1 ? `“${added[0]}”` : `${added.length} files`} to the Inbox` });
  }

  return {
    over,
    drop: {
      onDragOver: (e: DragEvent) => {
        if (!takes(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        if (!takes(e.dataTransfer)) return;
        e.preventDefault();
        setOver(false);
        void add([...e.dataTransfer.files], linkIn(e.dataTransfer));
      },
    },
  };
}
