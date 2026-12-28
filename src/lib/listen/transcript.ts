import type { ProseMirrorJSON } from '../../types/domain';
import type { Line, Source } from './types';

export const lineLabel = (source: Source): 'You' | 'Others' => (source === 'mic' ? 'You' : 'Others');

/** Words that, alone, only say "I'm listening" (spec §3) — "no" is left out: alone it is an answer. */
const BACKCHANNEL = new Set('sì si ok okay yeah yes yep mmh mh mm uh um eh ah oh beh bene certo esatto perfetto va giusto vero right sure'.split(' '));

/** A line that is only a backchannel ("Yeah.", "Sì, sì."): noise in the note and the summary. */
export function isBackchannel(text: string): boolean {
  const words = text.toLowerCase().replace(/[^\p{L}\s']/gu, ' ').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => BACKCHANNEL.has(w));
}

/** A turn spans at most this long, so a long stretch of one side keeps a time every minute. */
const TURN_SPAN_S = 60;

/** A side's run of consecutive lines, from `at` (seconds from the start). */
export interface Turn {
  source: Source;
  at: number;
  texts: string[];
}

/** The lines in time order; consecutive lines of one side, within a minute of the turn's start, are one turn. */
export function turns(lines: Line[]): Turn[] {
  const ordered = [...lines].sort((a, b) => a.at - b.at);
  return ordered.reduce<Turn[]>((acc, line) => {
    const last = acc[acc.length - 1];
    if (last && last.source === line.source && line.at - last.at < TURN_SPAN_S) {
      return [...acc.slice(0, -1), { ...last, texts: [...last.texts, line.text] }];
    }
    return [...acc, { source: line.source, at: line.at, texts: [line.text] }];
  }, []);
}

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** The clock time `seconds` into a recording that began at `startedAt`. */
export const clockAt = (startedAt: Date, seconds: number): string => clock(new Date(startedAt.getTime() + seconds * 1000));

/** "mm:ss" from the start of the recording, as the summary engine reads and writes times. */
export const mmss = (seconds: number): string => `${pad(Math.floor(seconds / 60))}:${pad(Math.floor(seconds % 60))}`;

/** Lines as the summary engine reads them: "mm:ss You: …". */
export function partText(lines: Line[]): string {
  return lines.map((l) => `${mmss(l.at)} ${lineLabel(l.source)}: ${l.text}`).join('\n');
}

/** The transcript as paragraphs, one per turn in time order — "10:02 Others: …", the clock time of the turn's start. */
export function turnParagraphs(lines: Line[], startedAt: Date): ProseMirrorJSON[] {
  return turns(lines).map((turn): ProseMirrorJSON => ({
    type: 'paragraph',
    content: [
      { type: 'text', text: `${clockAt(startedAt, turn.at)} ` },
      { type: 'text', text: `${lineLabel(turn.source)}:`, marks: [{ type: 'bold' }] },
      { type: 'text', text: ` ${turn.texts.join(' ')}` },
    ],
  }));
}

export interface RecordingBlockInput {
  recordingId: string;
  attachmentId: string | null;
  duration: number;
  /** The waveform; null when the recorder did not say. */
  peaks: number[] | null;
  startedAt: string;
  lines: Line[];
  /** Said before the transcript: the audio too long, no transcript and why. */
  notices: string[];
}

/**
 * The one block a recording leaves at the end of its note (spec §4.3): the audio, and the transcript
 * as its paragraphs; the raw lines keep their seconds for the summary and for playing from a moment.
 */
export function recordingBlock(r: RecordingBlockInput): ProseMirrorJSON {
  const notice = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  return {
    type: 'meetingRecording',
    attrs: { recordingId: r.recordingId, attachmentId: r.attachmentId, title: '', duration: r.duration, peaks: r.peaks, startedAt: r.startedAt, lines: r.lines, summary: null, moments: null },
    content: [...r.notices.map(notice), ...turnParagraphs(r.lines, new Date(r.startedAt))],
  };
}
