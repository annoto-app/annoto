import { localFlag, type LocalFlag } from '../localFlag';
import { muteKey } from '../feed/mutes';

// The Home's settings on this device (settings stay per device): each is a switch in Settings › Home.

/** Promises from your meetings (docs/home.md#promises-from-your-meetings): read each new meeting summary for them. */
export const promisesAfterMeetings = localFlag('annoto.home.promisesAfterMeetings', true);

/** Once a day, when idle, read yesterday's Daily note for promises (components/home/DailyPromisePass.tsx). Off by default. */
export const dailyPromisePass = localFlag('annoto.home.dailyPromisePass', false);

export type HomeSectionId = 'overdue' | 'waiting' | 'others' | 'projects';

/** Which sections of the Home are folded to their title (components/home/FoldSection). */
export const homeFolds: Record<HomeSectionId, LocalFlag> = {
  overdue: localFlag('annoto.home.folded.overdue', false),
  waiting: localFlag('annoto.home.folded.waiting', false),
  others: localFlag('annoto.home.folded.others', false),
  projects: localFlag('annoto.home.folded.projects', false),
};

const DECLINED_KEY = 'annoto.home.muteDeclined';

/** The people (muteKey) the person chose to keep when offered to mute them. */
export function declinedMutes(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(DECLINED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function declineMute(offer: { who: string; source: string }): void {
  try {
    localStorage.setItem(DECLINED_KEY, JSON.stringify([...new Set([...declinedMutes(), muteKey(offer)])]));
  } catch (e) {
    console.warn('Annoto could not save a Home setting.', e);
  }
}

const PASS_DAY_KEY = 'annoto.home.dailyPromisePassDay';

/** The day the Daily-note pass last ran (YYYY-MM-DD), or null. */
export function dailyPassDay(): string | null {
  try {
    return localStorage.getItem(PASS_DAY_KEY);
  } catch {
    return null;
  }
}

export function setDailyPassDay(day: string): void {
  try {
    localStorage.setItem(PASS_DAY_KEY, day);
  } catch (e) {
    // ponytail: storage refused: the pass may run again after a restart, which only reads the note again.
    console.warn('Annoto could not save when it last read the Daily note.', e);
  }
}
