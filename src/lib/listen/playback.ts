/**
 * Reading a recording as it plays: which paragraph of the (editable) transcript is being heard, what was said at a
 * moment, and who speaks along the waveform. Pure; the paragraphs are the note's text, the lines the recorder's.
 */
import { clockAt, lineLabel, turns as originalTurns, type Turn } from './transcript';
import type { Line } from './types';

/** A paragraph that is a turn: the second of the recording it begins at. */
export interface DocTurn { at: number; clock: string; who: 'You' | 'Others' | null }

const HEAD = /^(\d{2}:\d{2}) (?:(You|Others):)? ?/;
const DAY_S = 86_400;

/** Seconds from the start to a "HH:MM" clock time; a turn in the starting minute is at 0. */
function sinceStart(clock: string, startedAt: Date): number {
  const [h, m] = clock.split(':').map(Number);
  const began = startedAt.getHours() * 3600 + startedAt.getMinutes() * 60 + startedAt.getSeconds();
  const offset = (h * 3600 + m * 60 - began + DAY_S) % DAY_S;
  return offset > DAY_S - 60 ? 0 : offset;
}

function samePrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
}

/**
 * Each paragraph's turn, or null when it is not one. The clock time only says the minute, so a paragraph takes the
 * second of the recorded turn of that minute and side whose words are closest; without lines, the minute itself.
 */
export function docTurns(paragraphs: string[], lines: Line[] | null, startedAt: string | null): (DocTurn | null)[] {
  if (!startedAt) return paragraphs.map(() => null);
  const start = new Date(startedAt);
  const byMinute = new Map<string, Turn[]>();
  for (const turn of originalTurns(lines ?? [])) {
    const clock = clockAt(start, turn.at);
    byMinute.set(clock, [...(byMinute.get(clock) ?? []), turn]);
  }
  const taken = new Set<Turn>();
  return paragraphs.map((text) => {
    const head = HEAD.exec(text);
    if (!head) return null;
    const [whole, clock, who = null] = head;
    const words = text.slice(whole.length);
    let best: Turn | null = null;
    let score = -1;
    for (const turn of byMinute.get(clock) ?? []) {
      if (taken.has(turn) || (who && lineLabel(turn.source) !== who)) continue;
      const same = samePrefix(words, turn.texts.join(' '));
      if (same > score) { best = turn; score = same; }
    }
    if (best) taken.add(best);
    return { at: best ? best.at : sinceStart(clock, start), clock, who: who as DocTurn['who'] };
  });
}

/** The paragraph heard at `seconds`: the last turn begun by then (the first of those begun together), or -1. */
export function turnAt(turns: (DocTurn | null)[], seconds: number): number {
  let found = -1;
  let at = -1;
  turns.forEach((turn, i) => {
    if (turn && turn.at <= seconds && turn.at > at) { found = i; at = turn.at; }
  });
  return found;
}

/**
 * What was said at `seconds`, as the note has it: the recorded line while its words are still in the turn, else the
 * turn's own text. Words edited or deleted from the note never come back from the recorder's lines.
 */
export function saidAt(turns: (DocTurn | null)[], paragraphs: string[], lines: Line[] | null, seconds: number): string {
  const i = turnAt(turns, seconds);
  if (i < 0) return '';
  const text = paragraphs[i];
  let line: Line | undefined;
  for (const l of lines ?? []) if (l.at <= seconds && (!line || l.at >= line.at)) line = l;
  if (line && text.includes(line.text)) return `${lineLabel(line.source)}: ${line.text}`;
  return text.slice(text.indexOf(' ') + 1);
}

export type Speaker = 'you' | 'others';

/** Who speaks along the waveform: for each of `n` bars, the side whose lines cover most of its stretch. */
export function speakerBars(lines: Line[], duration: number, n: number): Speaker[] {
  const ordered = [...lines].sort((a, b) => a.at - b.at);
  const size = duration / n;
  let first = 0;
  return Array.from({ length: n }, (_, bar) => {
    const from = bar * size;
    const to = from + size;
    while (first + 1 < ordered.length && ordered[first + 1].at <= from) first++;
    let mine = 0;
    let theirs = 0;
    for (let i = first; i < ordered.length && ordered[i].at < to; i++) {
      const end = ordered[i + 1]?.at ?? duration;
      const covered = Math.max(0, Math.min(to, end) - Math.max(from, ordered[i].at));
      if (ordered[i].source === 'mic') mine += covered; else theirs += covered;
    }
    if (mine === theirs) return ordered[first]?.source === 'mic' ? 'you' : 'others';
    return mine > theirs ? 'you' : 'others';
  });
}
