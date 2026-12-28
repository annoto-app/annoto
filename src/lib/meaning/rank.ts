import type { Near } from './client';

/*
 * How near is near enough. Measured on the notes and questions in eval.ts with EmbeddingGemma: a note that answers
 * scores 0.38 to 0.44 at the median, and the best note for a subject the notes never mention 0.24, 0.31 at most in nine
 * of ten.
 */

/** ⌘K and AI clients list notes from here up: under it, half of what shows is unrelated. */
export const NEAR = 0.3;
/** Under a very near note, one this much further is noise. */
const SPREAD = 0.1;

/*
 * Related notes. Neither sign is enough alone: from 0.3 up, half of the notes that read alike are about something else,
 * and one shared word is most often "euro". Measured in eval/vault.eval.test.ts, where nine rows in ten are right with
 * these and two in three were with either sign.
 */

/** The rarity of the words two notes share, added up, from which the words alone tell: about two rare ones. */
export const SHARED_ENOUGH = 1.2;
/** What a shared rare word adds to how alike two notes read, and the most that count. */
const PER_SHARED = 0.1;
const MOST_SHARED = 3;
/** Notes that read less alike than this are not related, whatever words they share. */
const UNLIKE = 0.15;
const RELATED = 0.42;
/** Two notes nearer to each other than to any other are related from here up, with no word in common: the same thing said
 *  in other words, or in another language. */
export const NEAREST = 0.3;

/** How related two notes are, 0 when not enough to say so. `alike` is missing when their vectors can't tell: search by
 *  meaning is off, or one of them is not read yet or almost empty. `nearest`: each is the other's nearest. */
export function relatedness(shared: number, alike?: number, nearest = false): number {
  if (alike === undefined) return shared >= SHARED_ENOUGH ? shared : 0;
  const both = alike + PER_SHARED * Math.min(shared, MOST_SHARED);
  return (alike >= UNLIKE && both >= RELATED) || (nearest && alike >= NEAREST) ? both : 0;
}

/** The notes near enough to list, nearest first. */
export const nearEnough = (found: readonly Near[]): Near[] => found.filter((n) => n.score >= Math.max(NEAR, found[0].score - SPREAD));
