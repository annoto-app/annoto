import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Selection, type Transaction } from '@tiptap/pm/state';
import { ChevronRight } from '../../../lib/icons/ui';
import { saidAt } from '../../../lib/listen/playback';
import type { Line } from '../../../lib/listen/types';
import { RECORDING_SEEK_EVENT, NOW_CLASS, setPlayhead, transcriptOf, type RecordingSeek } from '../../../lib/editor/recordingTurns';
import { REVEAL_META } from '../../../lib/editor/folding';
import { useAttachmentUrl } from './useAttachmentUrl';
import { AudioPlayer } from './AudioNoteView';
import { RecordingWave } from './RecordingWave';
import { useFollow } from './useFollow';
import { useRecordingShape } from './useRecordingShape';

/** A transcript turn starts with its clock time: "10:01 Others: …". */
const TURN = /^(\d{2}:\d{2}) /;

/** The recording block: the audio on top, the transcript below it, closed until opened. */
export function MeetingRecordingView({ node, updateAttributes, editor, getPos }: NodeViewProps): ReactElement {
  const recordingId = node.attrs.recordingId as string | null;
  const attachmentId = node.attrs.attachmentId as string | null;
  const audio = useAttachmentUrl(attachmentId);
  const duration = node.attrs.duration as number;
  // Only once the audio is here, so that one still on another device is asked for once.
  const bars = useRecordingShape(node.attrs.peaks as number[] | null, audio.status === 'ready' ? attachmentId : null, duration);
  const lines = node.attrs.lines as Line[] | null;
  const [open, setOpen] = useState(false);
  const [seek, setSeek] = useState<{ seconds: number } | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Where the audio is: a ref, so that playing renders nothing until another turn is reached.
  const time = useRef<number | null>(null);
  const closedByHand = useRef(false);
  const [hearing, setHearing] = useState(false);

  let count = 0;
  node.content.forEach((p) => { if (TURN.test(p.textContent)) count++; });

  const said = useCallback((seconds: number) => {
    const { turns, paragraphs } = transcriptOf(node);
    return saidAt(turns, paragraphs, lines, seconds);
  }, [node, lines]);

  const { following, follow, unfollow, reveal } = useFollow(body);
  const light = useCallback((seconds: number | null) => {
    if ((time.current === null) !== (seconds === null)) setHearing(seconds !== null);
    time.current = seconds;
    if (recordingId && setPlayhead(editor, recordingId, node, seconds)) reveal();
  }, [editor, node, recordingId, reveal]);
  // Edits move the turns, and a transcript just opened has nothing scrolled yet.
  useEffect(() => { if (open) reveal(); }, [open, reveal]);
  // Leaving the block puts its light out.
  const latest = useRef(node);
  useLayoutEffect(() => { latest.current = node; }, [node]);
  useEffect(() => () => {
    if (recordingId && !editor.isDestroyed) queueMicrotask(() => { if (!editor.isDestroyed) setPlayhead(editor, recordingId, latest.current, null); });
  }, [editor, recordingId]);

  useEffect(() => {
    const onSeek = (e: Event) => {
      const { detail } = e as CustomEvent<RecordingSeek>;
      if (!recordingId || detail.recordingId !== recordingId) return;
      setOpen(true);
      follow();
      setSeek({ seconds: detail.seconds });
      light(detail.seconds); // with no audio to play, the turn is still shown
      // A moment picked elsewhere in the note asks to be seen; a time clicked in the transcript already is.
      if (!detail.here) requestAnimationFrame(() => wrapper.current?.scrollIntoView?.({ block: 'nearest' }));
    };
    document.addEventListener(RECORDING_SEEK_EVENT, onSeek);
    return () => document.removeEventListener(RECORDING_SEEK_EVENT, onSeek);
  }, [recordingId, follow, light]);
  // The cursor never sits in a closed transcript, where typing would go unseen: reaching it opens it.
  const contains = useCallback((at = editor.state.selection.from) => {
    const pos = getPos();
    return typeof pos === 'number' && at > pos && at < pos + node.nodeSize;
  }, [editor, getPos, node.nodeSize]);
  useEffect(() => {
    const onSelect = () => { if (contains()) setOpen(true); };
    editor.on('selectionUpdate', onSelect);
    return () => { editor.off('selectionUpdate', onSelect); };
  }, [editor, contains]);
  useEffect(() => {
    const onEdit = ({ transaction: tr }: { transaction: Transaction }) => {
      if ((tr.selectionSet || tr.docChanged) && contains()) unfollow();
      // Words found in the transcript: it opens, and the audio being heard does not scroll them away.
      const found = tr.getMeta(REVEAL_META) as number | undefined;
      if (found === undefined || !contains(found)) return;
      setOpen(true);
      if (time.current !== null) unfollow();
    };
    editor.on('transaction', onEdit);
    return () => { editor.off('transaction', onEdit); };
  }, [editor, contains, unfollow]);
  const toggle = () => {
    closedByHand.current = open;
    if (!open) { setOpen(true); return; }
    setOpen(false);
    const pos = getPos();
    if (contains() && typeof pos === 'number') {
      editor.commands.command(({ tr }) => { tr.setSelection(Selection.near(tr.doc.resolve(pos + node.nodeSize))); return true; });
    }
  };

  // Back to the audio: from the button, to the turn being heard.
  const backToNow = () => {
    follow();
    body.current?.querySelector<HTMLElement>(`.${NOW_CLASS} .rec-time`)?.focus({ preventScroll: true });
  };
  const shown = open || count === 0;

  return (
    <NodeViewWrapper ref={wrapper} className="media-block rec-block" data-open={shown ? '' : undefined}>
      {/* The player's controls never move the cursor (WebKit would put it in the transcript and open it). */}
      <div className="rec-block__head" contentEditable={false}
        onMouseDown={(e) => { if ((e.target as Element).closest('button, [role="slider"]')) e.preventDefault(); }}>
        {audio.status === 'ready' ? (
          <div onPlayCapture={() => { if (!closedByHand.current && count > 0) setOpen(true); }}>
            <AudioPlayer url={audio.url} duration={duration} bars={bars}
              title={(node.attrs.title as string) || ''} onChange={({ title }) => { if (title !== undefined) updateAttributes({ title }); }}
              playFrom={seek} fallbackName="Recording" kind="recording" onTime={light}
              wave={(w) => <RecordingWave {...w} bars={bars} lines={lines} said={said} />} />
          </div>
        ) : (
          <div className="audio-note audio-note--busy">
            {audio.status === 'loading' && attachmentId ? <><span className="audio-note__spinner" /><span>Loading…</span></> : <span>No audio for this recording</span>}
          </div>
        )}
        <div className="rec-block__under">
          {count > 0 && (
            <button type="button" className="rec-block__toggle" aria-expanded={open} onClick={toggle}>
              <ChevronRight size={14} aria-hidden="true" />Transcript · {count} {count === 1 ? 'turn' : 'turns'}
            </button>
          )}
          {!!lines?.length && audio.status === 'ready' && (
            <ul className="rec-block__legend" aria-label="Waveform colours">
              <li data-who="you">You</li>
              <li data-who="others">Others</li>
            </ul>
          )}
        </div>
      </div>
      <div className="rec-block__text">
        <div ref={body} className="rec-block__body">
          <NodeViewContent />
        </div>
        {shown && hearing && !following && (
          <button type="button" className="rec-block__back" contentEditable={false} onMouseDown={(e) => e.preventDefault()} onClick={backToNow}>Back to now</button>
        )}
      </div>
    </NodeViewWrapper>
  );
}
