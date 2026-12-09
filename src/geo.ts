/** Plane geometry on flat number arrays: rings as [x0, y0, x1, y1, …] in board mm, y up. */
import { circle } from './solid';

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

/** A thick polyline as rings: a quad for each segment and an octagon at each joint. */
export function strokeRings(p: number[], hw: number): number[][] {
  const out: number[][] = [];
  // Drop repeated points, so every stretch has a direction.
  const q: number[] = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) if (Math.hypot(p[i] - q[q.length - 2], p[i + 1] - q[q.length - 1]) > 1e-6) q.push(p[i], p[i + 1]);
  const n = q.length / 2;
  out.push(circle(q[0], q[1], hw, 8));
  if (n < 2) return out;
  out.push(circle(q[n * 2 - 2], q[n * 2 - 1], hw, 8));
  // Each stretch's left normal, hw long.
  const nx: number[] = [], ny: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = q[i * 2 + 2] - q[i * 2], dy = q[i * 2 + 3] - q[i * 2 + 1], l = Math.hypot(dx, dy);
    nx.push((-dy / l) * hw);
    ny.push((dx / l) * hw);
  }
  // At each corner, where the edges on either side meet, so that neighbouring stretches share
  // their corner points and the outline runs on unbroken: a polygon's facets at the joins
  // would leave ticks. Past a square corner, or where a stretch is too short to take the
  // mitre, the stretches end square and a disc fills the join.
  // Offsets at each corner, for the stretch ending there and the one starting there.
  const ex: number[] = [], ey: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    const ax = nx[i - 1], ay = ny[i - 1], bx = nx[i], by = ny[i];
    const k = hw * hw + ax * bx + ay * by;
    const back = Math.sqrt(Math.max(0, (hw * hw) / Math.max(k, 1e-9) * 2 - 1)) * hw;
    const la = Math.hypot(q[i * 2] - q[i * 2 - 2], q[i * 2 + 1] - q[i * 2 - 1]), lb = Math.hypot(q[i * 2 + 2] - q[i * 2], q[i * 2 + 3] - q[i * 2 + 1]);
    if (k < hw * hw * 0.45 || back * 2 > Math.min(la, lb)) {
      ex.push(ax, bx);
      ey.push(ay, by);
      out.push(circle(q[i * 2], q[i * 2 + 1], hw, 12));
      continue;
    }
    const m = (hw * hw) / k;
    ex.push((ax + bx) * m, (ax + bx) * m);
    ey.push((ay + by) * m, (ay + by) * m);
  }
  // Each stretch from its start's offsets to its end's.
  for (let i = 0; i < n - 1; i++) {
    const [sx, sy] = i === 0 ? [nx[0], ny[0]] : [ex[(i - 1) * 2 + 1], ey[(i - 1) * 2 + 1]];
    const [fx, fy] = i === n - 2 ? [nx[i], ny[i]] : [ex[i * 2], ey[i * 2]];
    const ax = q[i * 2], ay = q[i * 2 + 1], bx = q[i * 2 + 2], by = q[i * 2 + 3];
    out.push([ax - sx, ay - sy, bx - fx, by - fy, bx + fx, by + fy, ax + sx, ay + sy]);
  }
  return out;
}
