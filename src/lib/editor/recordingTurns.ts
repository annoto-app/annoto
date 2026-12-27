/**
 * What a recording's transcript shows on top of its text: a button on each turn's time that plays from there, and the
 * turn being heard, lit. Decorations only: the document is never written, so nothing is saved or undone, and the
 * cursor stays where it is.
 */
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { docTurns, turnAt, type DocTurn } from '../listen/playback';
import type { Line } from '../listen/types';

/** Play `recordingId` from `seconds`; `here` when asked from the transcript itself, so the note must not move. */
export const RECORDING_SEEK_EVENT = 'annoto:recording-seek';
export interface RecordingSeek { recordingId: string; seconds: number; here?: boolean }

export function seekRecording(recordingId: string, seconds: number, here = false): void {
  document.dispatchEvent(new CustomEvent<RecordingSeek>(RECORDING_SEEK_EVENT, { detail: { recordingId, seconds, ...(here && { here }) } }));
}

export const NOW_CLASS = 'rec-turn--now';

export interface Transcript { paragraphs: string[]; turns: (DocTurn | null)[] }

// Nodes never change, so a recording nobody edited is read once, however long it is.
const cache = new WeakMap<PMNode, Transcript>();

export function transcriptOf(node: PMNode): Transcript {
  let read = cache.get(node);
  if (!read) {
    const paragraphs: string[] = [];
    node.forEach((p) => paragraphs.push(p.textContent));
    read = { paragraphs, turns: docTurns(paragraphs, node.attrs.lines as Line[] | null, node.attrs.startedAt as string | null) };
    cache.set(node, read);
  }
  return read;
}

/** One stop for Tab; the arrows walk the times. */
function onTimeKey(event: KeyboardEvent): void {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  const button = event.currentTarget as HTMLButtonElement;
  const all = [...button.closest('.rec-block__body')!.querySelectorAll<HTMLButtonElement>('.rec-time')];
  const next = all[all.indexOf(button) + (event.key === 'ArrowDown' ? 1 : -1)];
  if (!next) return;
  all.forEach((b) => { b.tabIndex = -1; });
  next.tabIndex = 0;
  next.focus();
}

function timeButton(recordingId: string, turn: DocTurn, first: boolean): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'rec-time';
  button.tabIndex = first ? 0 : -1;
  button.setAttribute('aria-label', `Play from ${turn.clock}${turn.who ? `, ${turn.who}` : ''}`);
  button.addEventListener('mousedown', (e) => e.preventDefault()); // the cursor stays where it is
  button.addEventListener('click', () => seekRecording(recordingId, turn.at, true));
  button.addEventListener('keydown', onTimeKey);
  return button;
}

/** `heard` maps a recording to the paragraph being heard. */
function decorate(doc: PMNode, heard: Record<string, number>): DecorationSet {
  const all: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'meetingRecording') return !node.isTextblock;
    const id = node.attrs.recordingId as string | null;
    if (!id) return false;
    const { turns } = transcriptOf(node);
    const now = heard[id] ?? -1;
    let lit = false;
    const stop = turns.findIndex(Boolean); // where Tab enters
    node.forEach((p, offset, i) => {
      const turn = turns[i];
      const from = pos + 1 + offset;
      // A turn split in two stays lit to the next time.
      if (turn) lit = i === now;
      if (lit) all.push(Decoration.node(from, from + p.nodeSize, { class: NOW_CLASS, 'aria-current': 'true' }));
      if (!turn) return;
      all.push(Decoration.widget(from + 1, () => timeButton(id, turn, i === stop), {
        side: -1, key: `${id}:${turn.at}:${turn.clock}:${turn.who}:${i === stop}`, stopEvent: () => true, ignoreSelection: true,
      }));
      // With the space after it: the time is a column, so the words of every turn start on one line.
      all.push(Decoration.inline(from + 1, from + 1 + turn.clock.length + 1, { class: 'rec-turn__time' }));
    });
    return false;
  });
  return DecorationSet.create(doc, all);
}

interface State { playheads: Record<string, number>; set: DecorationSet }

const key = new PluginKey<State>('recordingTurns');

function heardIn(doc: PMNode, playheads: Record<string, number>): Record<string, number> {
  const heard: Record<string, number> = {};
  doc.descendants((node) => {
    const id = node.type.name === 'meetingRecording' ? (node.attrs.recordingId as string | null) : null;
    if (id && id in playheads) heard[id] = turnAt(transcriptOf(node).turns, playheads[id]);
    return node.type.name !== 'meetingRecording' && !node.isTextblock;
  });
  return heard;
}

const build = (state: EditorState, playheads: Record<string, number>): State =>
  ({ playheads, set: decorate(state.doc, heardIn(state.doc, playheads)) });

export const recordingTurnsPlugin = (): Plugin<State> => new Plugin<State>({
  key,
  state: {
    init: (_, state) => build(state, {}),
    apply: (tr, value, _, state) => {
      const meta = tr.getMeta(key) as { recordingId: string; seconds: number | null } | undefined;
      if (!meta) return tr.docChanged ? build(state, value.playheads) : value;
      const rest = Object.fromEntries(Object.entries(value.playheads).filter(([id]) => id !== meta.recordingId));
      return build(state, meta.seconds === null ? rest : { ...rest, [meta.recordingId]: meta.seconds });
    },
  },
  props: { decorations: (state) => key.getState(state)?.set },
});

/**
 * The recording is at `seconds` (null: not being listened to). Cheap to call every frame: nothing happens until
 * another turn is reached. True when the lit turn changed.
 */
export function setPlayhead(editor: Editor, recordingId: string, node: PMNode, seconds: number | null): boolean {
  const before = key.getState(editor.state)?.playheads[recordingId];
  const { turns } = transcriptOf(node);
  const index = (s: number | undefined | null) => (s === undefined || s === null ? -1 : turnAt(turns, s));
  // Mid-composition the view must not be redrawn; the next frame tries again.
  if (index(before) === index(seconds) || editor.view.composing) return false;
  editor.view.dispatch(editor.state.tr.setMeta(key, { recordingId, seconds }));
  return true;
}
