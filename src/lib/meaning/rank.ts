import type { Near } from './client';

/*
 * How near is near enough. Measured on the notes and questions in eval.ts with EmbeddingGemma: a note that answers
 * scores 0.38 to 0.44 at the median, and the best note for a subject the notes never mention 0.24, 0.31 at most in nine
 * of ten.
 */

/** ⌘K and AI clients list notes from here up: under it, half of what shows is unrelated. */
export const NEAR = 0.3;
/** Ask reads notes from here up: the model that answers reads them, not the person, so a near miss costs less. */
export const NEAR_FOR_ASK = 0.25;
/** Under a very near note, one this much further is noise. */
const SPREAD = 0.1;
/** Related notes (whole notes compared, meaning.rs `alike`) from here up. */
export const ALIKE = 0.3;

/** The notes near enough to list, nearest first. */
export const nearEnough = (found: readonly Near[]): Near[] => found.filter((n) => n.score >= Math.max(NEAR, found[0].score - SPREAD));

/** Reciprocal rank fusion's usual constant: how slowly a place down a list loses weight. */
const FUSION = 60;
/** A place among the words' finds counts as one this much further down. */
const WORDS_STEP = 2.5;

/**
 * The notes found by meaning and by words as one list. A note in both comes first; then two by meaning for each one by
 * words, which are what finds a name, a code or a figure.
 */
export function fuse(byMeaning: readonly string[], byWords: readonly string[]): string[] {
  const score = new Map(byMeaning.map((id, i) => [id, 1 / (FUSION + i + 1)]));
  byWords.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 / (FUSION + WORDS_STEP * (i + 1))));
  return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
