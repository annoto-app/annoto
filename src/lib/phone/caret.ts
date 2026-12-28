/** Kept between the line being written and what lies over the bottom of the page. */
const LINE_GAP_PX = 14;

/** Scrolls the page so that the line being written ends above `cover`: the bar over a phone's keyboard, or a menu on it. */
export function liftLine(page: Element | null, lineBottom: number, cover: Element): void {
  const hidden = lineBottom + LINE_GAP_PX - cover.getBoundingClientRect().top;
  if (hidden > 0) page?.scrollBy({ top: hidden });
}
