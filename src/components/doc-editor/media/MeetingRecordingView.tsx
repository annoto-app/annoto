import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Selection } from '@tiptap/pm/state';
import { ChevronRight } from '../../../lib/icons/ui';
import { AUDIO_BARS } from '../../../lib/media/media';
import { clockAt } from '../../../lib/listen/transcript';
import { RECORDING_SEEK_EVENT, type RecordingSeek } from '../../../lib/editor/MeetingRecordingNode';
import { useAttachmentUrl } from './useAttachmentUrl';
import { AudioPlayer } from './AudioNoteView';

/** A transcript turn starts with its clock time: "10:01 Others: …". */
const TURN = /^(\d{2}:\d{2}) /;

/** The recording block: the audio on top, the transcript below it, closed until opened. */
export function MeetingRecordingView({ node, updateAttributes, editor, getPos }: NodeViewProps): ReactElement {
  const recordingId = node.attrs.recordingId as string | null;
  const startedAt = node.attrs.startedAt as string | null;
  const audio = useAttachmentUrl(node.attrs.attachmentId as string | null);
  const [open, setOpen] = useState(false);
  const [seek, setSeek] = useState<{ seconds: number } | null>(null);
  const body = useRef<HTMLDivElement>(null);

  let count = 0;
  node.content.forEach((p) => { if (TURN.test(p.textContent)) count++; });

  useEffect(() => {
    const onSeek = (e: Event) => {
      const { detail } = e as CustomEvent<RecordingSeek>;
      if (!recordingId || detail.recordingId !== recordingId) return;
      setOpen(true);
      setSeek({ seconds: detail.seconds });
    };
    document.addEventListener(RECORDING_SEEK_EVENT, onSeek);
    return () => document.removeEventListener(RECORDING_SEEK_EVENT, onSeek);
  }, [recordingId]);

  // The cursor never sits in a closed transcript, where typing would go unseen: reaching it opens it.
  const contains = useCallback(() => {
    const pos = getPos();
    const { from } = editor.state.selection;
    return typeof pos === 'number' && from > pos && from < pos + node.nodeSize;
  }, [editor, getPos, node.nodeSize]);
  useEffect(() => {
    const onSelect = () => { if (contains()) setOpen(true); };
    editor.on('selectionUpdate', onSelect);
    return () => { editor.off('selectionUpdate', onSelect); };
  }, [editor, contains]);
  const toggle = () => {
    if (!open) { setOpen(true); return; }
    setOpen(false);
    const pos = getPos();
    if (contains() && typeof pos === 'number') {
      editor.commands.command(({ tr }) => { tr.setSelection(Selection.near(tr.doc.resolve(pos + node.nodeSize))); return true; });
    }
  };

  // Once open, bring the moment's turn into view: the last one that began by then.
  useEffect(() => {
    if (!seek || !startedAt || !body.current) return;
    // ponytail: "HH:MM" compares as text; a meeting across midnight lands on an earlier turn.
    const at = clockAt(new Date(startedAt), seek.seconds);
    const turn = [...body.current.querySelectorAll('p')].filter((p) => (p.textContent?.match(TURN)?.[1] ?? '99:99') <= at).at(-1);
    turn?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [seek, startedAt]);

  return (
    <NodeViewWrapper className="media-block rec-block" data-open={open || count === 0 ? '' : undefined}>
      <div className="rec-block__head" contentEditable={false}>
        {audio.status === 'ready' ? (
          <AudioPlayer url={audio.url} duration={node.attrs.duration as number} bars={(node.attrs.peaks as number[] | null) ?? Array(AUDIO_BARS).fill(0.3)}
            title={(node.attrs.title as string) || ''} onChange={({ title }) => { if (title !== undefined) updateAttributes({ title }); }}
            playFrom={seek} fallbackName="Recording" kind="recording" />
        ) : (
          <div className="audio-note audio-note--busy">
            {audio.status === 'loading' && node.attrs.attachmentId ? <><span className="audio-note__spinner" /><span>Loading…</span></> : <span>No audio for this recording.</span>}
          </div>
        )}
        {count > 0 && (
          <button type="button" className="rec-block__toggle" aria-expanded={open} onClick={toggle}>
            <ChevronRight size={14} aria-hidden="true" />Transcript · {count} {count === 1 ? 'turn' : 'turns'}
          </button>
        )}
      </div>
      <div ref={body} className="rec-block__body">
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
}
