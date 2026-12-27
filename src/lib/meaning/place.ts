import type { Near } from './client';

/*
 * Which note each to-do belongs to, by meaning. Long general notes are a little near everything, so a note's usual
 * nearness to these to-dos counts against it, by half. Measured with eval/filing.ts: what is offered is right nearly
 * always, for about half of the to-dos that have a note. A wrong offer costs more than a missing one: the rest are listed
 * by month, and can be filed by hand.
 */

const USUAL_WEIGHT = 0.5;
/** The nearest place, from here up. */
const PLACE_NEAR = 0.2;
/** And this much nearer than the next. */
const PLACE_LEAD = 0.08;
/** Notes to look through for the places among them: days and meetings are near too. */
export const PLACE_REACH = 300;

const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / (list.length || 1);

/** `found`: the notes near each to-do, by its text. Gives a place for those that have one. */
export function placesFor(found: ReadonlyMap<string, readonly Near[]>, places: ReadonlySet<string>): Map<string, string> {
  const rows = [...found].map(([text, near]) => ({
    text,
    scores: new Map(near.filter((n) => places.has(n.objectId)).map((n) => [n.objectId, n.score])),
    // A place further than all that came back is at most as near as the last of them.
    floor: near.at(-1)?.score ?? 0,
  }));
  const ids = [...new Set(rows.flatMap((r) => [...r.scores.keys()]))];
  const usual = new Map(ids.map((id) => [id, mean(rows.map((r) => r.scores.get(id) ?? r.floor))]));
  const all = mean([...usual.values()]);
  return new Map(rows.flatMap(({ text, scores }): [string, string][] => {
    const [first, second] = [...scores].map(([id, score]) => ({ id, score: score - USUAL_WEIGHT * (usual.get(id)! - all) })).sort((a, b) => b.score - a.score);
    return first && first.score >= PLACE_NEAR && first.score - (second?.score ?? 0) >= PLACE_LEAD ? [[text, first.id]] : [];
  }));
}
