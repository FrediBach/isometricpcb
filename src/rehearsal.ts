import type { PenLayer } from './gcode';
import { LIFT_SECONDS, polylineLength } from './plot';

/**
 * A plot laid out in time, to rehearse it before it starts and to follow it while it runs.
 * The clock is the same estimate `measure()` makes for the stats footer: drawing at the plot
 * speed, pen-up travel at twice that, and a fixed time for each lift.
 */

/** One pen of one sheet, as the plotter runs it, from the sheet's origin and back. */
export type Run = {
  /** Which pen, counted from 0 as in `PEN_NAMES`. */
  pen: number;
  label: string;
  /** Which sheet of a set, counted from 0. */
  panel: number;
  /** The sheet's top-left corner on the wall, mm. */
  at: [number, number];
  /** The strokes in plot order, in the sheet's own mm (y down). */
  lines: number[][];
  /** Seconds into the plot when this pen starts and when it is back at the origin. */
  start: number;
  end: number;
  /** When each stroke's pen goes down, and when it lifts. */
  down: Float64Array;
  up: Float64Array;
};

export type Timeline = { runs: Run[]; seconds: number };

/** The pens of each sheet, as read back from their SVGs. */
export type SheetLayers = { panel: number; at: [number, number]; layers: PenLayer[] };

/** Every pen of every sheet in plot order, sheet by sheet, timed at `speed` mm/s. */
export function timeline(sheets: SheetLayers[], speed: number): Timeline {
  const runs: Run[] = [];
  let t = 0;
  for (const sheet of sheets)
    for (const layer of sheet.layers) {
      const n = layer.lines.length;
      const down = new Float64Array(n);
      const up = new Float64Array(n);
      const start = t;
      let x = 0;
      let y = 0;
      for (let k = 0; k < n; k++) {
        const l = layer.lines[k];
        t += Math.hypot(l[0] - x, l[1] - y) / (speed * 2) + LIFT_SECONDS;
        down[k] = t;
        t += polylineLength(l) / speed;
        up[k] = t;
        x = l[l.length - 2];
        y = l[l.length - 1];
      }
      t += Math.hypot(x, y) / (speed * 2);
      runs.push({ pen: layer.pen, label: layer.label, panel: sheet.panel, at: sheet.at, lines: layer.lines, start, end: t, down, up });
    }
  return { runs, seconds: t };
}

/**
 * Where a plot stands. Runs before `run` are done (or those `full` marks, when following a
 * real plot, whose pens need not run in order); in `run`, strokes before `stroke` are done and
 * `part` of stroke `stroke` is drawn, by length. `pos` is the pen, in the sheet's own mm, and
 * `from` is where it set off from while it travels with the pen up.
 */
export type Cursor = {
  run: number;
  stroke: number;
  part: number;
  pos: [number, number] | null;
  from: [number, number] | null;
  full?: boolean[];
};

const lerp = (a: [number, number], b: [number, number], f: number): [number, number] => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
const first = (l: number[]): [number, number] => [l[0], l[1]];
const last = (l: number[]): [number, number] => [l[l.length - 2], l[l.length - 1]];

/** How many of a sorted array's values are at most `v`. */
function countUpTo(a: ArrayLike<number>, v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Where the plot stands `t` seconds in. */
export function moment(tl: Timeline, t: number): Cursor {
  const { runs } = tl;
  let r = 0;
  while (r < runs.length && runs[r].end <= t) r++;
  if (r === runs.length) return { run: r, stroke: 0, part: 0, pos: null, from: null };
  const run = runs[r];
  const n = run.lines.length;
  const k = countUpTo(run.up, t);
  if (k === n) {
    // Every stroke is drawn: the pen goes home.
    const from = n ? last(run.lines[n - 1]) : ([0, 0] as [number, number]);
    const left = n ? run.up[n - 1] : run.start;
    const f = run.end > left ? (t - left) / (run.end - left) : 1;
    return { run: r, stroke: n, part: 0, pos: lerp(from, [0, 0], Math.max(0, f)), from };
  }
  const line = run.lines[k];
  if (t >= run.down[k]) {
    const part = run.up[k] > run.down[k] ? (t - run.down[k]) / (run.up[k] - run.down[k]) : 1;
    return { run: r, stroke: k, part, pos: along(line, part).pos, from: null };
  }
  // Travelling to the stroke with the pen up, then putting the pen down.
  const from = k ? last(run.lines[k - 1]) : ([0, 0] as [number, number]);
  const left = k ? run.up[k - 1] : run.start;
  const arrive = run.down[k] - LIFT_SECONDS;
  const f = arrive > left ? Math.min(1, Math.max(0, (t - left) / (arrive - left))) : 1;
  return { run: r, stroke: k, part: 0, pos: lerp(from, first(line), f), from };
}

/** Seconds into the plot at a cursor, for the scrubber while following a real plot. */
export function timeAt(tl: Timeline, c: Cursor): number {
  const run = tl.runs[c.run];
  if (!run) return tl.seconds;
  const k = c.stroke;
  if (k >= run.lines.length) return run.end;
  if (c.part > 0) return run.down[k] + (run.up[k] - run.down[k]) * c.part;
  return k ? run.up[k - 1] : run.start;
}

/** The first `part` of a polyline, by length, and the point where it ends. */
export function along(line: number[], part: number): { line: number[]; pos: [number, number] } {
  if (part >= 1) return { line, pos: last(line) };
  const goal = polylineLength(line) * Math.max(0, part);
  const out = [line[0], line[1]];
  let s = 0;
  for (let i = 2; i < line.length; i += 2) {
    const ax = line[i - 2];
    const ay = line[i - 1];
    const d = Math.hypot(line[i] - ax, line[i + 1] - ay);
    if (s + d >= goal) {
      const f = d > 0 ? (goal - s) / d : 0;
      const p: [number, number] = [ax + (line[i] - ax) * f, ay + (line[i + 1] - ay) * f];
      out.push(p[0], p[1]);
      return { line: out, pos: p };
    }
    s += d;
    out.push(line[i], line[i + 1]);
  }
  return { line, pos: last(line) };
}

/** How many G-code lines behind the last one GRBL took the pen can be: its planner buffer and then some. */
const LOOKBACK = 64;

/** The nearest point of a polyline to (px, py): its squared distance and how far along it lies, by length. */
function nearest(line: number[], px: number, py: number): { d2: number; part: number } {
  let best = Infinity;
  let bestAt = 0;
  let s = 0;
  for (let i = 2; i < line.length; i += 2) {
    const ax = line[i - 2];
    const ay = line[i - 1];
    const dx = line[i] - ax;
    const dy = line[i + 1] - ay;
    const len2 = dx * dx + dy * dy;
    const u = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const qx = ax + dx * u - px;
    const qy = ay + dy * u - py;
    const d2 = qx * qx + qy * qy;
    const len = Math.sqrt(len2);
    if (d2 < best) {
      best = d2;
      bestAt = s + len * u;
    }
    s += len;
  }
  return { d2: best, part: s > 0 ? bestAt / s : 1 };
}

/**
 * Which stroke a running pen is on. GRBL answers a line as soon as it is planned, so the
 * pen runs some way behind the `taken` lines; its reported position, in the sheet's mm,
 * picks out the stroke among the last few: along a stroke with the pen down, or on the way
 * to one with the pen up. `starts` holds each stroke's first line in the stream.
 */
export function follow(lines: number[][], starts: number[], taken: number, pos: [number, number] | null, penDown: boolean): { stroke: number; part: number } {
  const n = lines.length;
  const hi = Math.max(0, countUpTo(starts, taken - 1) - 1);
  const lo = Math.max(0, countUpTo(starts, taken - 1 - LOOKBACK) - 1);
  if (!pos || !n) return { stroke: Math.min(lo, n), part: 0 };
  const [px, py] = pos;
  if (penDown) {
    let best = { stroke: lo, part: 0, d2: Infinity };
    for (let k = lo; k <= Math.min(hi, n - 1); k++) {
      const m = nearest(lines[k], px, py);
      if (m.d2 < best.d2) best = { stroke: k, part: m.part, d2: m.d2 };
    }
    return { stroke: best.stroke, part: best.part };
  }
  // Pen up: on the way into stroke k, from the end of stroke k − 1 (or the origin); k = n is the way home.
  let best = { stroke: lo, d2: Infinity };
  for (let k = lo; k <= Math.min(hi + 1, n); k++) {
    const from = k ? last(lines[k - 1]) : [0, 0];
    const to = k < n ? first(lines[k]) : [0, 0];
    const m = nearest([from[0], from[1], to[0], to[1]], px, py);
    if (m.d2 < best.d2) best = { stroke: k, d2: m.d2 };
  }
  return { stroke: best.stroke, part: 0 };
}
