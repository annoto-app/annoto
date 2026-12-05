import { useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { ArrowDown } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { useListenSelector } from '../../stores/ListenContext';
import { clockAt, lineLabel, turns } from '../../lib/listen/transcript';
import { formatDuration } from '../../lib/media/media';
import type { Source } from '../../lib/listen/types';
import { seekRecording, type MeetingRecordingAttrs } from '../../lib/editor/MeetingRecordingNode';
import type { AnnotoObject } from '../../types/domain';
import { useNav } from '../../stores/NavContext';
import { useNow } from '../home/useNow';
import { PrepRail } from './MeetingPrep';
import { useNotePrep } from './useMeetingPrep';

const LISTENING = 'Listening — the transcript appears as people speak.';
const DEFERRED = 'The speech model is still downloading — the transcript is written when you stop.';
const STARTING = 'Starting the microphone and the call…';
/** This close to the bottom counts as the bottom (rounding, a last pixel). */
const BOTTOM_PX = 4;
const MINUTE = 60_000;

/**
 * The conversation so far, in turns, with the line being said. It follows new lines while you are at
 * the bottom; scroll up — even a little — and it stays where you are, with Latest to come back.
 */
function Conversation(): ReactElement | null {
  const status = useListenSelector((s) => s.status);
  const deferred = useListenSelector((s) => s.deferred);
  const lines = useListenSelector((s) => s.lines);
  const live = useListenSelector((s) => s.live);
  const startedAt = useListenSelector((s) => s.startedAt);
  const shown = useMemo(() => turns(lines), [lines]);
  const list = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  /** Where the list last scrolled itself: below it, the person scrolled. */
  const pinned = useRef(0);
  const [behind, setBehind] = useState(false);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (following.current) {
      el.scrollTop = el.scrollHeight;
      pinned.current = el.scrollTop;
    } else setBehind(true);
  }, [lines, live]);

  const speaking = (Object.entries(live) as [Source, string | undefined][]).filter((entry): entry is [Source, string] => !!entry[1]);
  if (lines.length === 0 && speaking.length === 0) {
    if (status === 'stopping') return null;
    return <p className="meeting-rail__quiet">{status === 'preparing' ? STARTING : deferred ? DEFERRED : LISTENING}</p>;
  }

  // A recording always has its start; the margin time is left out in the moment before it does.
  const start = startedAt ? new Date(startedAt) : null;
  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    if (el.scrollHeight - el.clientHeight - el.scrollTop <= BOTTOM_PX) {
      following.current = true;
      setBehind(false);
    } else if (el.scrollTop < pinned.current) following.current = false;
  };
  const latest = () => {
    const el = list.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      pinned.current = el.scrollTop;
    }
    following.current = true;
    setBehind(false);
  };
  return (
    <div className="rec-convo">
      <ol className="rec-convo__list" ref={list} onScroll={onScroll} role="log" aria-label="Transcript so far" aria-relevant="additions">
        {shown.map((turn) => (
          <li key={`${turn.source}-${turn.at}`} className="rec-turn">
            <time className="rec-turn__at">{start ? clockAt(start, turn.at) : ''}</time>
            <div>
              <span className="rec-turn__who">{lineLabel(turn.source)}</span>
              {/* One span per line: a screen reader hears the new line, not the whole turn again. */}
              <p className="rec-turn__text">{turn.texts.map((text, i) => <span key={i}>{i > 0 ? ` ${text}` : text}</span>)}</p>
            </div>
          </li>
        ))}
        {speaking.map(([source, text]) => (
          <li key={`live-${source}`} className="rec-turn rec-live" aria-hidden="true">
            <span className="rec-turn__at" />
            <div>
              <span className="rec-turn__who">{lineLabel(source)}</span>
              <p className="rec-turn__text">{text}<span className="rec-caret" /></p>
            </div>
          </li>
        ))}
      </ol>
      {behind ? (
        <div className="rec-latest">
          <Button variant="secondary" size="sm" className="rec-latest__btn" leadingIcon={<ArrowDown aria-hidden="true" />} onClick={latest}>Latest</Button>
        </div>
      ) : null}
    </div>
  );
}

/** "01:05" → 65. */
const secondsOf = (at: string): number => {
  const [m, s] = at.split(':').map(Number);
  return (m || 0) * 60 + (s || 0);
};

/** The summary of the note's last recording, its key moments, or how it is coming (spec §4.3). */
function SummaryRail({ noteId, recording }: { noteId: string; recording: MeetingRecordingAttrs }): ReactElement {
  const { recordingId, summary, moments } = recording;
  const lines = recording.lines ?? [];
  const model = useListenSelector((s) => s.summaryModel);
  const busy = useListenSelector((s) => s.summarizing?.recordingId === recordingId);
  const error = useListenSelector((s) => (s.summaryError?.recordingId === recordingId ? s.summaryError.message : null));
  const summarize = useListenSelector((s) => s.summarize);
  const retryModel = useListenSelector((s) => s.retryModel);
  const again = () => { if (recordingId) void summarize(noteId, recordingId, lines); };

  let body: ReactElement;
  if (busy) body = <p className="meeting-rail__quiet meeting-rail__busy">Writing the summary…</p>;
  else if (error) {
    body = (
      <div className="meeting-rail__error" role="status">
        <TriangleAlert aria-hidden="true" />
        <span>{`Couldn't write the summary (${error}).`}</span>
        <Button variant="ghost" size="sm" onClick={again}>Try again</Button>
      </div>
    );
  } else if (summary) body = <p className="meeting-rail__summary">{summary}</p>;
  else if (model.state === 'unavailable') body = <p className="meeting-rail__quiet">Summaries are not available on this computer.</p>;
  else if (model.state === 'failed') {
    body = (
      <div className="meeting-rail__error" role="status">
        <TriangleAlert aria-hidden="true" />
        <span>{`Couldn't get the summary model (${model.message}).`}</span>
        <Button variant="ghost" size="sm" onClick={() => void retryModel()}>Try again</Button>
      </div>
    );
  } else if (model.state !== 'ready') body = <p className="meeting-rail__quiet">The summary comes when its model is ready.</p>;
  else body = <Button variant="secondary" size="sm" className="meeting-rail__make" onClick={again} disabled={!lines.length || !recordingId}>Summarize</Button>;

  return (
    <aside className="day-grid__rail meeting-rail" aria-label="Meeting summary">
      <section className="day-railsec">
        <div className="day-railsec__h">
          <h2 className="day-railsec__lbl">Summary</h2>
          {summary && !busy && model.state === 'ready' && lines.length > 0 && recordingId ? (
            <Button variant="ghost" size="sm" className="meeting-rail__again" onClick={again}>Summarize again</Button>
          ) : null}
        </div>
        {body}
      </section>
      {!busy && moments?.length ? (
        <section className="day-railsec">
          <div className="day-railsec__h"><h2 className="day-railsec__lbl">Key moments</h2></div>
          <ol className="meeting-moments">
            {moments.map((m) => {
              const at = secondsOf(m.at);
              // Where it is in the recording, as the player counts it.
              const time = formatDuration(at);
              return (
                <li key={`${m.at}-${m.title}`} className="meeting-moment">
                  <button type="button" className="meeting-moment__at" aria-label={`Play from ${time}`} onClick={() => recordingId && seekRecording(recordingId, at)}>{time}</button>
                  <div>
                    <strong className="meeting-moment__title">{m.title}</strong>
                    <p className="meeting-moment__line">{m.line}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}
    </aside>
  );
}

/** What the note's right column shows: the live transcript of a recording here, the last one's summary, or nothing. */
function useMeetingRail(noteId: string, recording: MeetingRecordingAttrs | null): 'live' | 'summary' | null {
  const live = useListenSelector((s) => s.status !== 'idle' && s.noteId === noteId && !s.railHidden);
  if (live) return 'live';
  return recording?.summary || recording?.lines?.length ? 'summary' : null;
}

/** The Meeting note's right column (spec §4.2, §4.3). */
export function MeetingRail({ noteId, recording }: { noteId: string; recording: MeetingRecordingAttrs | null }): ReactElement | null {
  const kind = useMeetingRail(noteId, recording);
  const setRailHidden = useListenSelector((s) => s.setRailHidden);
  if (kind === 'summary' && recording) return <SummaryRail noteId={noteId} recording={recording} />;
  if (kind !== 'live') return null;
  return (
    <aside className="day-grid__rail meeting-rail meeting-rail--live" aria-label="Live transcript">
      <section className="day-railsec">
        <div className="day-railsec__h">
          <h2 className="day-railsec__lbl">Live transcript</h2>
          <Button variant="ghost" size="sm" className="meeting-rail__hide" onClick={() => setRailHidden(true)}>Hide</Button>
        </div>
        <Conversation />
      </section>
    </aside>
  );
}

/**
 * A Meeting note's body: the note, and beside it the right column when there is something for it
 * (as the Daily's): the live transcript, the last summary, or — until the meeting is over — its
 * prep. The same elements either way, so the editor is not remounted when the column comes.
 */
export function MeetingGrid({ note, recording, children }: { note: AnnotoObject; recording: MeetingRecordingAttrs | null; children: ReactNode }): ReactElement {
  const rail = useMeetingRail(note.id, recording);
  const now = useNow(MINUTE);
  const prep = useNotePrep(note, now);
  const { openTarget } = useNav();
  const showPrep = !rail && prep;
  return (
    <div className={rail || showPrep ? 'meeting-grid day-grid' : 'meeting-grid'}>
      <div className="meeting-grid__col">{children}</div>
      {rail ? <MeetingRail noteId={note.id} recording={recording} /> : null}
      {showPrep ? <PrepRail prep={prep} onOpen={(id) => openTarget({ kind: 'object', objectId: id })} /> : null}
    </div>
  );
}
