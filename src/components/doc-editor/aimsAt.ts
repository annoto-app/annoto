export interface Point { x: number; y: number }
interface Box { left: number; right: number; top: number; bottom: number }

/** Which side of the line a→b the point p is on. */
const side = (p: Point, a: Point, b: Point): number => (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);

/**
 * Whether a pointer that went `from` → `to` is heading into a submenu at `box`: inside the triangle from where it
 * was to the two corners of the box's near edge.
 */
export function aimsAt(from: Point, to: Point, box: Box): boolean {
  const x = box.left >= from.x ? box.left : box.right;
  if (Math.abs(x - to.x) >= Math.abs(x - from.x)) return false;
  const corners: [Point, Point, Point] = [from, { x, y: box.top }, { x, y: box.bottom }];
  const sides = corners.map((a, i) => side(to, a, corners[(i + 1) % 3]));
  return sides.every((s) => s >= 0) || sides.every((s) => s <= 0);
}
