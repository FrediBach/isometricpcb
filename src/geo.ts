/** Plane geometry on flat number arrays: rings as [x0, y0, x1, y1, …] in board mm, y up. */

/** Signed area of a flat [x0, y0, x1, y1, ...] ring; positive when counter-clockwise (y up). */
export function ringArea(pts: ArrayLike<number>): number {
  let a = 0;
  const n = pts.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) a += (pts[j] - pts[i]) * (pts[j + 1] + pts[i + 1]);
  return a / 2;
}

function crossesRay(x: number, y: number, pts: ArrayLike<number>, i: number, j: number): boolean {
  const yi = pts[i + 1], yj = pts[j + 1];
  return yi > y !== yj > y && x < ((pts[j] - pts[i]) * (y - yi)) / (yj - yi) + pts[i];
}

/** Whether a point is inside a ring, using the even-odd rule. */
export function pointInRing(x: number, y: number, pts: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2)
    if (crossesRay(x, y, pts, i, j)) inside = !inside;
  return inside;
}
