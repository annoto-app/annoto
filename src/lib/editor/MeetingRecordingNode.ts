import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { MeetingRecordingView } from '../../components/doc-editor/media/MeetingRecordingView';
import type { ProseMirrorJSON } from '../../types/domain';
import type { Line, Moment } from '../listen/types';

/** Ask the recording `recordingId` to open its transcript and play from `seconds`. */
export const RECORDING_SEEK_EVENT = 'annoto:recording-seek';
export interface RecordingSeek { recordingId: string; seconds: number }

export function seekRecording(recordingId: string, seconds: number): void {
  document.dispatchEvent(new CustomEvent<RecordingSeek>(RECORDING_SEEK_EVENT, { detail: { recordingId, seconds } }));
}

/** What a recording block keeps (spec §4.3). */
export interface MeetingRecordingAttrs {
  recordingId: string | null;
  attachmentId: string | null;
  title: string;
  duration: number;
  peaks: number[] | null;
  /** ISO time the recording began: turns and moments get their clock time from it. */
  startedAt: string | null;
  lines: Line[] | null;
  summary: string | null;
  moments: Moment[] | null;
}

/** The note's last recording: the one its right column speaks of. */
export function lastRecording(doc: ProseMirrorJSON): MeetingRecordingAttrs | null {
  const block = (doc.content ?? []).findLast((n) => n.type === 'meetingRecording');
  return (block?.attrs as MeetingRecordingAttrs | undefined) ?? null;
}

const DEFAULTS: MeetingRecordingAttrs = {
  recordingId: null, attachmentId: null, title: '', duration: 0, peaks: null, startedAt: null, lines: null, summary: null, moments: null,
};

/**
 * A meeting recording (spec §4.3): the audio, its raw lines and summary in attrs, the transcript
 * turns as paragraphs — editable, searchable, closed until opened. Every attr rides in one
 * `data-recording` JSON attribute, so copy and paste keep the arrays.
 */
export const MeetingRecordingNode = Node.create({
  name: 'meetingRecording',
  group: 'block',
  content: 'paragraph*',
  // Not `defining`: pasted turns would bring the whole recording (audio, summary) along.
  isolating: true,
  addAttributes: () => Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { default: v, rendered: false }])),
  parseHTML: () => [{
    tag: 'div[data-meeting-recording]',
    getAttrs: (el: HTMLElement) => {
      try { return JSON.parse(el.getAttribute('data-recording') ?? '{}') as Record<string, unknown>; } catch { return {}; }
    },
  }],
  renderHTML: ({ node }) => ['div', mergeAttributes({ 'data-meeting-recording': '', 'data-recording': JSON.stringify(node.attrs) }), 0],
  addNodeView: () => ReactNodeViewRenderer(MeetingRecordingView),
});
