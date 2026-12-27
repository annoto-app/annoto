/**
 * The other tabs' widths after closing the one at `closing` with the pointer: the next takes its width, so its ✕ is
 * under the pointer; after the last one, the tab before stretches over its place. `shrink` is how much shorter the
 * strip's content gets.
 */
export function heldWidths(widths: readonly number[], closing: number, gap: number): { widths: number[]; shrink: number } {
  const last = closing === widths.length - 1;
  const rest = widths
    .map((w, i) => {
      if (!last && i === closing + 1) return widths[closing];
      return last && i === closing - 1 ? w + gap + widths[closing] : w;
    })
    .filter((_, i) => i !== closing);
  return { widths: rest, shrink: last ? 0 : widths[closing + 1] + gap };
}
