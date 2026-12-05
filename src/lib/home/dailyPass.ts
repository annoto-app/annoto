// The Daily-note pass (docs/home.md#from-your-daily-note): once a day, when Annoto has been idle a while, the writing
// model reads yesterday's Daily note for promises. Yesterday's, because today's is still being written, and in a
// finished note "tomorrow" is today. Pure; components/home/DailyPromisePass.tsx runs it.
import type { AnnotoObject } from '../../types/domain';
import { addDays } from '../date/day';

/** No key or click in Annoto for this long counts as idle. */
export const IDLE_MS = 5 * 60_000;
/** A day's pass gives up after this many failures (the model busy each time, or broken): quiet, not a retry loop. */
export const MAX_FAILURES = 3;

export interface PassState {
  on: boolean;
  /** The day it last ran, or null. */
  lastDay: string | null;
  today: string;
  /** Since the last key or click in Annoto. */
  idleMs: number;
  /** A meeting is recorded or summarized, or dictation is on: the model is theirs. */
  busy: boolean;
  modelReady: boolean;
}

export function passDue(s: PassState): boolean {
  return s.on && s.modelReady && !s.busy && s.lastDay !== s.today && s.idleMs >= IDLE_MS;
}

/** The Daily note the pass reads on `today`: yesterday's, if there is one. */
export function passNote(objects: readonly AnnotoObject[], dailyNoteTypeId: string | null, today: string): AnnotoObject | null {
  const day = addDays(today, -1);
  return objects.find((o) => o.typeId === dailyNoteTypeId && o.title === day) ?? null;
}
