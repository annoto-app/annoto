// Fractional ordering. `before` = position of the preceding sibling (or null),
// `after` = position of the following sibling (or null).
//
// Returns a value strictly between the neighbours, or `null` when float64
// precision has collapsed — i.e. the two neighbours are so close that their
// midpoint rounds onto one of them (heavy repeated inserts/reorders at the same
// slot, GH #34). On null the caller must renumber the sibling list to restore
// spacing (see BlockRepo.placeAfter).
export function positionBetween(before: number | null, after: number | null): number | null {
  if (before === null && after === null) return 1;
  if (before === null) return after! - 1; // prepend: always leaves room
  if (after === null) return before + 1; // append: always leaves room
  const mid = (before + after) / 2;
  return mid > before && mid < after ? mid : null;
}
