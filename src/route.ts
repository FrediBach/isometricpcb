/**
 * Routing: the traces and vias of the top layer, laid on a fine grid by an octilinear search,
 * the way boards are routed. Traces turn by 45° and never doubles back; they keep clear of
 * other nets, of part bodies and of the board's edge, and never cross. A trace that can't get
 * past may go under what blocks it, through a pair of vias, on a bottom layer never drawn. What gets wired follows
 * real boards: each decoupling capacitor to its chip's supply pin and a via to ground, buses
 * leaving a chip side by side and spreading to the parts and vias around it, buses between
 * facing sides of chips and connectors, pins fanned out to vias, and long buses down
 * the routing blocks, following the image's lines as Contours asks. See docs/board-rules.md.
 */
import type { MaskField } from './image-masks';
import { POUR, TRACES, BARE, cellAt, type Pad, type Part, type Plan, type Trace, type Via } from './board';
import { topPaths, type Assembly } from './recipes';
import { CAP } from './footprints';
import { hash, sequence } from './rng';
import type { Settings } from './settings';
import type { ArtKeep } from './art';
import type { BankReport } from './circuits';
import { LINK_PART_KINDS } from './stack';

/** Direction steps of the octilinear grid, counter-clockwise from +x. */
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
/** Extra cost of a turn by k eighths; three or more eighths is not allowed. */
const TURN = [0, 0.35, 1.6];

export const SIGNAL = 0.2;
export const POWER_TRACE = 0.5;
/** A supply branch that can leave a drilled pad on the signal routing grid, in board mm. */
const SUPPLY_BRANCH = 0.35;
const THROUGH_HOLE = new Set([
  'axial', 'disc', 'film', 'photoresistor', 'seven-segment', 'opto-slot', 'sounder', 'encoder', 'loop-tp', 'radial', 'dip', 'header', 'link', 'link-top', 'to92', 'to220', 'sip', 'dip-switch', 'toroid', 'trimmer', 'led-th', 'zif', 'pot', 'toggle', 'tact-ra', 'cell', 'piezo',
  'valve', 'nixie', 'vfd', 'air-variable', 'core-memory', 'air-coil', 'dekatron', 'relay', 'crystal-detector', 'ferrite-rod', 'spiderweb-coil', 'eprom', 'wafer-switch', 'reed-switch', 'humidity-sensor', 'filament-lamp', 'pot-core',
  'moving-meter', 'flip-dot', 'magic-eye', 'camera', 'pir', 'ultrasonic', 'fan', 'speaker', 'vibration-motor', 'optical-encoder', 'transformer', 'spring-tank',
]);
/** Two-ended parts whose pads escape straight out from the body's centre. */
const TWO_ENDED = new Set(['chip', 'crystal', 'diode', 'can', 'coin']);
const PASSIVE_PARTS = new Set(['chip', 'air-coil', 'crystal-detector', 'ferrite-rod', 'spiderweb-coil', 'pot-core', 'reed-switch', 'filament-lamp', 'humidity-sensor', 'moving-meter', 'speaker', 'led-th', 'axial', 'disc', 'film', 'photoresistor', 'tantalum', 'tp', 'loop-tp']);
const VIA: [number, number] = [0.6, 0.3];
/** How far a trace may run under the board between its pair of vias, mm. */
const HOP_REACH = 8;
/** What going under the board costs a trace, as so many mm more of it on top. */
const HOP_COST = 3;

/** Where image lines run across the board: a unit direction and how clearly, per plan cell. */
export type Flow = {
  dx: Float32Array;
  dy: Float32Array;
  strength: Float32Array;
  /** Source tone at a point on the board, or null outside the picture. */
  toneAt?: (x: number, y: number) => number | null;
};

/** The pad pairs the router joined and those it could not. */
export type RoutingReport = {
  completed: [number, number][];
  unresolved: [number, number][];
  /** The draw lab counts pin probes and searches, and marks the long links' slice of the completed pairs. */
  longLinks?: { blockedExitChecks: number; attempted: number; start: number; end: number };
  /** The image-guided strip searches and their completed pad pairs, for the draw lab. */
  corridors?: {
    candidates: number; attempted: number; start: number; end: number;
    /** Strips that used one of the pass's tries: both parts had a facing row with a signal pin. */
    tries: number;
    /** Component pairs that had no reachable facing signal pins, with why each part had none (null where it had some). */
    withoutPins: { parts: [number, number]; causes: [PinShortage | null, PinShortage | null] }[];
    /** Pad pairs for which the top-side search found no acceptable route. */
    failedPairs: [number, number][];
  };
  /** The bank pass's account of each pour cell and candidate, filled by placement. */
  banks?: BankReport;
  /** Indices of the dual-row chips placement turned to face a signal row along their stroke. */
  stripTurns?: number[];
};
/**
 * Why a part offers no pins to a strip: no pin row faces the other part, the facing row has no
 * signal pin, or its signal pins are taken or walled in.
 */
export type PinShortage = 'noFacingRow' | 'noSignalPin' | 'pinsTaken';
export type Routed = { traces: Trace[]; vias: Via[]; routingReport?: RoutingReport };

/** The routing grid: which net owns each cell, or -1 where nothing may go. */
class Grid {
  readonly W: number;
  readonly H: number;
  readonly owner: Int32Array;
  readonly cost: Float32Array;
  /** How close each cell lies alongside copper already laid, 0 to 1: Bundling makes these cells cheaper. */
  readonly hug: Float32Array;
  /** Share of a step's cost taken off beside laid copper. */
  bundle = 0;
  /** The direction a trace must head in to arrive on each pad cell, or -1 for any; how far off it may be, in eighths, in `bend`. */
  readonly entry: Int8Array;
  readonly bend: Int8Array;
  /**
   * The bottom layer, never seen: which net owns each cell, or -1. Drilled pads and vias go
   * through it, and so do the runs of traces that pass under the top through a pair of vias.
   */
  readonly under: Int32Array;
  /** Cells inside a part's courtyard, where a trace going under the board puts no via. */
  readonly yard: Uint8Array;
  /** While set, `mark` and `markUnder` note each cell they change and its old owner here (a cell of the bottom layer as -1 - c), so the change can be taken back. */
  log: number[] | null = null;
  readonly parent: number[] = [0];
  private stamp: Int32Array;
  private g: Float32Array;
  private from: Int32Array;
  private gen = 0;
  constructor(readonly hw: number, readonly hh: number, readonly p: number) {
    this.W = Math.floor((hw * 2) / p);
    this.H = Math.floor((hh * 2) / p);
    const n = this.W * this.H;
    this.owner = new Int32Array(n);
    this.cost = new Float32Array(n).fill(1);
    this.hug = new Float32Array(n);
    this.entry = new Int8Array(n).fill(-1);
    this.bend = new Int8Array(n);
    this.under = new Int32Array(n);
    this.yard = new Uint8Array(n);
    this.stamp = new Int32Array(n * 8);
    this.g = new Float32Array(n * 8);
    this.from = new Int32Array(n * 8);
  }
  x(i: number) { return -this.hw + (i + 0.5) * this.p; }
  y(j: number) { return -this.hh + (j + 0.5) * this.p; }
  i(x: number) { return Math.floor((x + this.hw) / this.p); }
  j(y: number) { return Math.floor((y + this.hh) / this.p); }
  net(): number {
    this.parent.push(this.parent.length);
    return this.parent.length - 1;
  }
  root(n: number): number {
    while (this.parent[n] !== n) n = this.parent[n] = this.parent[this.parent[n]];
    return n;
  }
  join(a: number, b: number): void {
    this.parent[this.root(b)] = this.root(a);
  }
  /** Whether a cell and the cells within `r` of it are free or already this net's, or the net `to` it is heading for. */
  open(c: number, r: number, net: number, to = net): boolean {
    const i = c % this.W, j = (c - i) / this.W;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) return false;
        const o = this.owner[jj * this.W + ii];
        if (o === 0) continue;
        if (o < 0) return false;
        const ro = this.root(o);
        if (ro !== net && ro !== to) return false;
      }
    return true;
  }
  /**
   * Give cell c and the cells within `r` of it to `net`, or free them with net 0. A net takes only
   * free cells: one it took from another net's trace, where clearances overlap by a necked pin,
   * would let a later trace of its own run straight across that trace.
   */
  mark(c: number, r: number, net: number): void {
    const i = c % this.W, j = (c - i) / this.W;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) continue;
        const k = jj * this.W + ii;
        if (this.owner[k] < 0 || this.owner[k] === net || (net !== 0 && this.owner[k] !== 0)) continue;
        this.log?.push(k, this.owner[k]);
        this.owner[k] = net;
      }
  }
  /** Whether a run under the board may pass cell c and the cells within `r` of it, for net `net`. */
  clearUnder(c: number, r: number, net: number): boolean {
    const i = c % this.W, j = (c - i) / this.W;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) return false;
        const o = this.under[jj * this.W + ii];
        if (o !== 0 && (o < 0 || this.root(o) !== net)) return false;
      }
    return true;
  }
  markUnder(c: number, r: number, net: number): void {
    const i = c % this.W, j = (c - i) / this.W;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) continue;
        const k = jj * this.W + ii;
        if (this.under[k] < 0 || this.under[k] === net) continue;
        this.log?.push(-1 - k, this.under[k]);
        this.under[k] = net;
      }
  }
  /** Take back the changes noted in a log, last first. */
  undo(log: number[]): void {
    for (let k = log.length - 2; k >= 0; k -= 2) {
      const c = log[k];
      if (c >= 0) this.owner[c] = log[k + 1];
      else this.under[-1 - c] = log[k + 1];
    }
  }
  /** Mark the cells a trace's width beside a laid path as good places for the next trace to run. */
  alongside(path: number[], r: number): void {
    if (!this.bundle) return;
    for (const c of path) {
      const i = c % this.W, j = (c - i) / this.W;
      for (let d = r + 1; d <= r + 2; d++) {
        const w = d === r + 1 ? 1 : 0.6;
        for (let dj = -d; dj <= d; dj++)
          for (let di = -d; di <= d; di++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== d) continue;
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) continue;
            const k = jj * this.W + ii;
            if (this.hug[k] < w) this.hug[k] = w;
          }
      }
    }
  }
  block(x0: number, y0: number, x1: number, y1: number, value = -1, layer: Int32Array | Uint8Array = this.owner): void {
    const i0 = Math.max(0, this.i(x0)), i1 = Math.min(this.W - 1, this.i(x1)), j0 = Math.max(0, this.j(y0)), j1 = Math.min(this.H - 1, this.j(y1));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) layer[j * this.W + i] = value;
  }

  /**
   * An octilinear path from a cell to any cell of net `to`, for net `net` at clearance
   * `r`, leaving the first cell in direction `dir0` if it is given; null if there's none in reach.
   * Within `neckA` cells of the start and `neckB` of the goal the path keeps no clearance, as a
   * wide trace necks down to leave or reach a pin between close neighbours. With `dir0` given,
   * the path leaves within `spread` eighths of it and takes no square turn in its first `escape`
   * cells, as a trace leaves a pad straight or at 45°. It arrives on a pad cell only heading the
   * way `entry` asks. With `hop` given, the path may pass straight under what blocks its way, from
   * a via to another at most `HOP_REACH` mm on, at that much more cost: two cells a hop apart in
   * the path. The run under keeps clear of the bottom layer's copper.
   */
  search(start: number, dir0: number, net: number, to: number, goal: [number, number], r: number, reach: number, budget = Infinity, neckA = 0, neckB = 0, escape = 0, spread = 0, hop = 0): number[] | null {
    const { W, H } = this;
    this.gen++;
    const gen = this.gen;
    const si = start % W, sj = (start - si) / W;
    const [gx, gy] = [this.i(goal[0]), this.j(goal[1])];
    const lo = [Math.max(0, Math.min(si, gx) - reach), Math.max(0, Math.min(sj, gy) - reach)];
    const hi = [Math.min(W - 1, Math.max(si, gx) + reach), Math.min(H - 1, Math.max(sj, gy) + reach)];
    // A binary heap of states by estimated cost. Entries sift through a hole rather than by
    // swapping: the same comparisons and order, with half the writes, in the router's hottest loop.
    const heap: number[] = [];
    const keys: number[] = [];
    const push = (s: number, f: number) => {
      let k = heap.length;
      heap.push(s);
      keys.push(f);
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (keys[up] <= f) break;
        heap[k] = heap[up];
        keys[k] = keys[up];
        k = up;
      }
      heap[k] = s;
      keys[k] = f;
    };
    const pop = () => {
      const top = heap[0];
      const lastS = heap.pop()!, lastK = keys.pop()!;
      const n = heap.length;
      if (n) {
        let k = 0;
        for (;;) {
          const a = 2 * k + 1, b = a + 1;
          let m = k, mk = lastK;
          if (a < n && keys[a] < mk) {
            m = a;
            mk = keys[a];
          }
          if (b < n && keys[b] < mk) m = b;
          if (m === k) break;
          heap[k] = heap[m];
          keys[k] = keys[m];
          k = m;
        }
        heap[k] = lastS;
        keys[k] = lastK;
      }
      return top;
    };
    // A distant connection spends its search budget along the direction of its destination.
    const heuristicWeight = Number.isFinite(budget) ? 1.4 : 0.75;
    const h = (i: number, j: number) => {
      const dx = Math.abs(i - gx), dy = Math.abs(j - gy);
      return (Math.max(dx, dy) + 0.414 * Math.min(dx, dy)) * heuristicWeight;
    };
    const dirs = dir0 < 0 ? [0, 1, 2, 3, 4, 5, 6, 7] : Array.from({ length: 2 * spread + 1 }, (_, k) => (dir0 + k - spread + 8) & 7);
    for (const d of dirs) {
      const s = start * 8 + d;
      this.stamp[s] = gen;
      this.g[s] = 0;
      this.from[s] = -1;
      push(s, h(si, sj));
    }
    let expanded = 0;
    const limit = Math.min(budget, (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * 6);
    const hopMax = Math.max(4, Math.round(HOP_REACH / this.p));
    /** Whether a step onto cell nc, not the goal's, is barred. */
    const barred = (nc: number) => {
      const o = this.owner[nc];
      return !(o > 0 && this.root(o) === to) && !this.open(nc, r, net, to);
    };
    /** Whether an owner is another net's copper or blocked ground, neither this net nor the one it joins. */
    const foreign = (o: number) => o !== 0 && (o < 0 || (this.root(o) !== net && this.root(o) !== to));
    while (heap.length && expanded++ < limit) {
      const s = pop();
      const c = s >> 3, d = s & 7;
      const i = c % W, j = (c - i) / W;
      const gs = this.g[s];
      if (c !== start && this.owner[c] > 0 && this.root(this.owner[c]) === to) {
        const path: number[] = [];
        for (let t = s; t >= 0; t = this.from[t]) path.push(t >> 3);
        return path.reverse();
      }
      const leaving = dir0 >= 0 && Math.max(Math.abs(i - si), Math.abs(j - sj)) < escape;
      // Under what bars the way straight on, from a via here to one beyond it, as two-layer boards
      // do: never by a pin, only on bare board outside courtyards where a via fits at both ends,
      // and clear of the bottom's copper.
      const i1 = i + DX[d], j1 = j + DY[d], i2 = i1 + DX[d], j2 = j1 + DY[d];
      if (hop && !this.yard[c] && this.owner[c] === 0 && Math.max(Math.abs(i - si), Math.abs(j - sj)) > Math.max(2, escape, neckA) && i2 >= lo[0] && j2 >= lo[1] && i2 <= hi[0] && j2 <= hi[1] && (barred(j1 * W + i1) || barred(j2 * W + i2)) && this.open(c, 1, net, to) && this.clearUnder(c, 1, net)) {
        const diag = DX[d] !== 0 && DY[d] !== 0;
        for (let k = 1, kMax = diag ? Math.round(hopMax / Math.SQRT2) : hopMax; k <= kMax; k++) {
          const mi = i + k * DX[d], mj = j + k * DY[d];
          if (mi < lo[0] || mj < lo[1] || mi > hi[0] || mj > hi[1]) break;
          const mc = mj * W + mi;
          if (k >= 3 && !this.yard[mc] && this.owner[mc] === 0 && this.open(mc, 1, net, to) && this.clearUnder(mc, 1, net)) {
            const ns = mc * 8 + d, ng = gs + hop + k * (diag ? 1.414 : 1);
            if (this.stamp[ns] !== gen || this.g[ns] > ng) {
              this.stamp[ns] = gen;
              this.g[ns] = ng;
              this.from[ns] = s;
              push(ns, ng + h(mi, mj));
            }
            break;
          }
          // The run under passes this cell, and a diagonal run both corners it cuts.
          if (!this.clearUnder(mc, r, net) || (diag && (!this.clearUnder(mj * W + mi - DX[d], 0, net) || !this.clearUnder((mj - DY[d]) * W + mi, 0, net)))) break;
        }
      }
      for (let t = -2; t <= 2; t++) {
        if (leaving && (t === 2 || t === -2)) continue;
        const nd = (d + t + 8) & 7;
        const ni = i + DX[nd], nj = j + DY[nd];
        if (ni < lo[0] || nj < lo[1] || ni > hi[0] || nj > hi[1]) continue;
        const nc = nj * W + ni;
        const o = this.owner[nc];
        const arrive = o > 0 && this.root(o) === to;
        // A square pad is reached heading into it, as its `entry` and `bend` allow.
        const e = this.entry[nc];
        if (arrive && e >= 0 && Math.min((nd - e) & 7, (e - nd) & 7) > this.bend[nc]) continue;
        const necked = Math.max(Math.abs(ni - si), Math.abs(nj - sj)) <= neckA || Math.max(Math.abs(ni - gx), Math.abs(nj - gy)) <= neckB;
        if (!arrive && !this.open(nc, necked ? 0 : r, net, to)) continue;
        if (DX[nd] && DY[nd]) {
          // Never squeeze diagonally past another net's corner.
          const a = this.owner[j * W + ni], b = this.owner[nj * W + i];
          if (foreign(a) || foreign(b)) continue;
          // Nor cut across a trace of the net it is joining: with both corners on it, step onto one of them instead.
          if (a > 0 && b > 0 && this.root(a) === to && this.root(b) === to) continue;
        }
        const step = (DX[nd] && DY[nd] ? 1.414 : 1) * this.cost[nc] * (1 - this.bundle * this.hug[nc]) + TURN[Math.abs(t)];
        const ns = nc * 8 + nd;
        const ng = gs + step;
        if (this.stamp[ns] === gen && this.g[ns] <= ng) continue;
        this.stamp[ns] = gen;
        this.g[ns] = ng;
        this.from[ns] = s;
        push(ns, ng + h(ni, nj));
      }
    }
    return null;
  }
}

/**
 * How many cells round a trace of this width are kept from other nets, so that two traces on
 * neighbouring free cells keep a little copper-free board between them.
 */
function clearance(width: number, p: number): number {
  return Math.max(width >= 0.45 ? 1 : 0, Math.ceil(((width + 0.05) / p - 1) / 2 - 1e-9));
}

/** A polyline's length, mm. */
function lengthOf(pts: number[]): number {
  let l = 0;
  for (let i = 2; i < pts.length; i += 2) l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return l;
}

/** Whether a step runs along one of the grid's eight directions. */
const octilinear = (dx: number, dy: number) => {
  const a = Math.atan2(dy, dx) / (Math.PI / 4);
  return Math.abs(a - Math.round(a)) < 1e-6;
};

/**
 * Shape a trace's corners as the style asks. Angled keeps the router's 45° turns and mitres any
 * square corner, as layout tools do; curved turns every corner on an arc, as on hand-taped
 * boards, tighter for square corners than for 45° ones so that neighbouring traces stay apart.
 * No corner takes more than half of either side, so neighbouring corners never meet.
 */
export function corners(pts: number[], style: 'angled' | 'curved', p: number): number[] {
  const n = pts.length / 2;
  if (n < 3) return pts;
  const out = [pts[0], pts[1]];
  for (let i = 1; i < n - 1; i++) {
    const x = pts[i * 2], y = pts[i * 2 + 1];
    const ax = x - pts[i * 2 - 2], ay = y - pts[i * 2 - 1], bx = pts[i * 2 + 2] - x, by = pts[i * 2 + 3] - y;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-6 || lb < 1e-6) continue;
    const ux = ax / la, uy = ay / la, vx = bx / lb, vy = by / lb;
    const turn = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
    const room = 0.5 * Math.min(la, lb);
    if (style === 'angled') {
      // Only square corners between two grid directions, so the mitre stays on the grid too.
      if (Math.abs(turn - Math.PI / 2) > 1e-3 || !octilinear(ax, ay) || !octilinear(bx, by)) out.push(x, y);
      else {
        const t = Math.min(p, room * 0.9);
        out.push(x - ux * t, y - uy * t, x + vx * t, y + vy * t);
      }
      continue;
    }
    if (turn < 1e-3 || turn > Math.PI * 0.8) {
      out.push(x, y);
      continue;
    }
    const half = Math.tan(turn / 2);
    const t = Math.min((turn > 1 ? 2 : 5) * p * half, room);
    const R = t / half;
    const side = ux * vy - uy * vx > 0 ? 1 : -1;
    // The arc's centre, R in from where it leaves the incoming side.
    const sx = x - ux * t, sy = y - uy * t;
    const cx = sx - uy * side * R, cy = sy + ux * side * R;
    const a0 = Math.atan2(sy - cy, sx - cx);
    const steps = Math.max(2, Math.ceil(turn / (Math.PI / 16)));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (side * turn * k) / steps;
      out.push(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    }
  }
  out.push(pts[n * 2 - 2], pts[n * 2 - 1]);
  return out;
}

/** Direction index of a unit vector on the grid, or -1. */
function dirOf(v?: [number, number]): number {
  if (!v) return -1;
  const a = Math.round((Math.atan2(v[1], v[0]) / Math.PI) * 4);
  return (a + 8) & 7;
}

/** Wire up the placed parts and lay buses down the routing blocks. */
export function route(hw: number, hh: number, parts: Part[], pads: Pad[], holes: { x: number; y: number; ring: number }[], plan: Plan, set: Settings, flow?: Flow, assemblies: Assembly[] = [], keepClear?: (x: number, y: number) => boolean, masks?: MaskField, art?: ArtKeep, reportLinks = false, corridorClear?: (x: number, y: number) => boolean): Routed {
  const p = Math.max(0.3, Math.round(Math.min(1, 1.5 / set.zoom) * 20) / 20);
  const grid = new Grid(hw, hh, p);
  // Trace widths as Trace width asks, and how strongly new traces keep beside laid ones.
  const sig = SIGNAL * set.traceWidth, pwr = POWER_TRACE * set.traceWidth, branch = SUPPLY_BRANCH * set.traceWidth;
  grid.bundle = 0.4 * set.bundling;
  const rnd = sequence(set.seed * 104729 + 3);
  const traces: Trace[] = [];
  const vias: Via[] = [];
  const diagnostics = reportLinks ? { blockedExitChecks: 0, attempted: 0, start: 0, end: 0 } : undefined;
  const corridors: RoutingReport['corridors'] = reportLinks ? { candidates: 0, attempted: 0, tries: 0, start: 0, end: 0, withoutPins: [], failedPairs: [] } : undefined;
  const routingReport: RoutingReport | undefined = keepClear || diagnostics ? { completed: [], unresolved: [], longLinks: diagnostics, corridors } : undefined;
  const amount = Math.min(4, set.routing);
  // Spare terminals on a narrow image stroke serve nearby parts, like other passive inputs.
  const passiveReach = 7;
  const stripPorts = new Set(assemblies.filter(g => g.onStrip).flatMap(g => g.ports));
  // Masks can set Routing for parts of the board: it decides what is wired there, and the buses.
  const local = masks?.varies('routing') ? masks : undefined;
  const amountAt = (x: number, y: number) => (local ? Math.min(4, local.at('routing', x, y)) : amount);
  const maxRouting = local?.peak('routing') ?? set.routing;
  if (maxRouting <= 0) return { traces, vias, routingReport };

  // Clear of the board's edge and its holes.
  const edge = 0.6;
  grid.block(-hw, -hh, hw, -hh + edge);
  grid.block(-hw, hh - edge, hw, hh);
  grid.block(-hw, -hh, -hw + edge, hh);
  grid.block(hw - edge, -hh, hw, hh);
  for (const h of holes)
    for (const layer of [grid.owner, grid.under]) grid.block(h.x - h.ring - 0.5, h.y - h.ring - 0.5, h.x + h.ring + 0.5, h.y + h.ring + 0.5, -1, layer);
  // Part bodies, then each pad as a net of its own.
  for (const part of parts) {
    grid.block(part.x - part.cx + 0.25, part.y - part.cy + 0.25, part.x + part.cx - 0.25, part.y + part.cy - 0.25);
    grid.block(part.x - part.cx, part.y - part.cy, part.x + part.cx, part.y + part.cy, 1, grid.yard);
  }
  const padNet = pads.map(() => grid.net());
  const padCells: number[][] = pads.map(() => []);
  pads.forEach((pad, k) => {
    const net = padNet[k];
    pad.net = net;
    const i0 = grid.i(pad.x - pad.hx), i1 = grid.i(pad.x + pad.hx), j0 = grid.j(pad.y - pad.hy), j1 = grid.j(pad.y + pad.hy);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        if (i < 0 || j < 0 || i >= grid.W || j >= grid.H) continue;
        const x = grid.x(i), y = grid.y(j);
        if (Math.abs(x - pad.x) <= pad.hx + 1e-6 && Math.abs(y - pad.y) <= pad.hy + 1e-6) {
          grid.owner[j * grid.W + i] = net;
          padCells[k].push(j * grid.W + i);
        }
      }
    // A pad smaller than the grid still takes the cell under its centre.
    const ci = grid.i(pad.x), cj = grid.j(pad.y);
    if (!padCells[k].length && ci >= 0 && cj >= 0 && ci < grid.W && cj < grid.H) {
      grid.owner[cj * grid.W + ci] = net;
      padCells[k].push(cj * grid.W + ci);
    }
  });
  // Which way a trace leaves each pad: its own way out, or for a two-ended part along the part's
  // axis, away from its middle. A square pad with a way out is left straight or at 45°, with no
  // square turn at its toe, and reached heading in: a pin of a row within 45° of its way out,
  // through its outer end; a two-ended part's pad within 90°, through its end or its side, never
  // from between its pads. A round pad may be met from any side, as on real boards.
  const ways = pads.map((pad): [number, number] | undefined => {
    if (pad.out) return pad.out;
    const part = parts[pad.part];
    const dx = pad.x - part.x, dy = pad.y - part.y;
    // A DPAK's tab is left the same way, away from its legs.
    if ((part.pads.length !== 2 && !(part.kind === 'dpak' && pad.role === 'pwr')) || Math.abs(dx) + Math.abs(dy) < 0.1) return undefined;
    return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
  });
  const square = pads.map((pad, k) => !!ways[k] && !pad.round);
  pads.forEach((_, k) => {
    if (!square[k]) return;
    const e = dirOf([-ways[k]![0], -ways[k]![1]]), bend = pads[k].out ? 1 : 2;
    for (const c of padCells[k]) {
      grid.entry[c] = e;
      grid.bend[c] = bend;
    }
  });
  /** The direction a trace leaves pad k in, or -1 for any, and how far from it, in eighths. */
  const exitOf = (k: number) => (pads[k].out || square[k] ? dirOf(ways[k]) : -1);
  const spreadOf = (k: number) => (pads[k].out ? 0 : 2);
  /** How many cells from a square pad a trace runs before it may turn square. */
  const escapeOf = (k: number) => (square[k] ? Math.max(1, Math.round(0.6 / p)) : 0);
  // Each square pad keeps its way out through the rim of its own courtyard, for its own net: on
  // a coarse grid the body's blocked cells can reach past a pin's toe and wall it in. Only where
  // each pin of the row has a column of cells to itself: finer rows would share lanes.
  const lanes: number[][] = pads.map(() => []);
  const across = (k: number, q: number) => Math.abs((pads[k].x - pads[q].x) * ways[k]![1] - (pads[k].y - pads[q].y) * ways[k]![0]);
  pads.forEach((pad, k) => {
    if (!square[k]) return;
    const part = parts[pad.part], [dx, dy] = ways[k]!, net = padNet[k];
    if (part.pads.some((q) => q !== k && ways[q] && ways[q]![0] === dx && ways[q]![1] === dy && across(k, q) < p + 0.1)) return;
    const far = (dx ? part.cx : part.cy) - (dx * (pad.x - part.x) + dy * (pad.y - part.y));
    // Cell by cell out from the pad until open board, or past the rim: the blocked body covers
    // whole cells, so on a coarse grid it can reach most of a cell beyond the courtyard.
    for (let d = dx ? pad.hx : pad.hy; d <= far + p; d += p / 3) {
      const i = grid.i(pad.x + dx * d), j = grid.j(pad.y + dy * d);
      if (i < 0 || j < 0 || i >= grid.W || j >= grid.H) break;
      const c = j * grid.W + i;
      if (grid.owner[c] === net) continue;
      if (grid.owner[c] !== -1) break;
      const x = grid.x(i), y = grid.y(j);
      if (Math.abs(x) >= hw - edge || Math.abs(y) >= hh - edge || dx * (x - part.x) + dy * (y - part.y) > (dx ? part.cx : part.cy) + p / 2) break;
      grid.owner[c] = net;
      grid.entry[c] = grid.entry[padCells[k][0]];
      grid.bend[c] = grid.bend[padCells[k][0]];
      lanes[k].push(c);
    }
  });
  // Open the pad's outward edge through the clearance rim of its own courtyard.
  // The body stays blocked. Copper is committed only when the subsequent search succeeds.
  const drilled = (part: Part) => THROUGH_HOLE.has(part.kind) || (part.kind === 'coin' && part.size[0] === 1) || (part.kind === 'crystal' && part.size[3] >= 2);
  const through = set.era > 0 && set.routing > 1 && parts.some(drilled);
  // Drilled pads go through the board, its bottom layer too.
  pads.forEach((pad, k) => {
    if (drilled(parts[pad.part])) for (const c of padCells[k]) grid.markUnder(c, 1, padNet[k]);
  });
  if (through || keepClear || set.routing > 4)
    for (const pad of pads) {
      const part = parts[pad.part];
      const hole = through && drilled(part);
      if (!hole && !keepClear && set.routing <= 4) continue;
      let out = pad.out;
      if (!out && hole && (part.kind === 'header' || part.kind === 'sip' || part.kind === 'link' || part.kind === 'link-top')) {
        // Header rows escape across the short axis, including the pins in the middle.
        out = part.rot % 2 ? [pad.x < part.x ? -1 : 1, 0] : [0, pad.y < part.y ? -1 : 1];
      }
      if (!out && (hole || TWO_ENDED.has(part.kind))) {
        const dx = pad.x - part.x,
          dy = pad.y - part.y;
        if (Math.abs(dx) + Math.abs(dy) > 0.1) out = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
      }
      if (!out) continue;
      const [dx, dy] = out;
      const extent = dx ? part.cx : part.cy;
      const reach = extent - (dx * (pad.x - part.x) + dy * (pad.y - part.y));
      for (let d = 0; d <= reach + p / 2; d += p / 3) {
        const i = grid.i(pad.x + dx * d),
          j = grid.j(pad.y + dy * d);
        if (i < 0 || i >= grid.W || j < 0 || j >= grid.H) continue;
        const x = grid.x(i),
          y = grid.y(j),
          c = j * grid.W + i;
        if (Math.abs(x) >= hw - edge || Math.abs(y) >= hh - edge || Math.abs(x - part.x) > part.cx || Math.abs(y - part.y) > part.cy) continue;
        if (grid.owner[c] === -1 && !keepClear?.(x, y)) grid.owner[c] = 0;
      }
    }

  // Routing blocks are cheap to cross and bare board dear, so traces gather where the image is busy.
  for (let j = 0; j < grid.H; j++)
    for (let i = 0; i < grid.W; i++) {
      const c = cellAt(plan, grid.x(i), grid.y(j));
      const z = c < 0 ? BARE : plan.zone[c];
      const k = j * grid.W + i;
      if (keepClear && !grid.owner[k] && keepClear(grid.x(i), grid.y(j))) grid.owner[k] = -1;
      // Board art is wired to nothing, and copper keeps clear of it.
      if (art && !grid.owner[k] && art.hits(grid.x(i) - grid.p / 2, grid.y(j) - grid.p / 2, grid.x(i) + grid.p / 2, grid.y(j) + grid.p / 2)) grid.owner[k] = -1;
      grid.cost[k] = z === TRACES ? 0.75 : z === BARE ? 1.6 - 0.4 * (c < 0 ? 0 : plan.fill[c]) : z === POUR ? 1.3 : 1;
    }

  const used = new Uint8Array(pads.length);
  /** The cells of each laid trace, by its index, for length tuning. */
  const laid = new Map<number, { path: number[]; net: number; r: number; from?: [number, number]; to?: [number, number] }>();
  /** A trace's points: where it starts, the corners of its path, and where it ends. */
  const pointsOf = (path: number[], from?: [number, number], to?: [number, number]): number[] => {
    const pts: number[] = [];
    if (from) pts.push(from[0], from[1]);
    for (let k = 0; k < path.length; k++) {
      const c = path[k];
      const x = grid.x(c % grid.W), y = grid.y(Math.floor(c / grid.W));
      // Keep only the corners.
      if (k > 0 && k < path.length - 1) {
        const a = path[k - 1], b = path[k + 1];
        if (b - c === c - a) continue;
      }
      pts.push(x, y);
    }
    // Finish at the pad or via aimed for, if that is where the path ended: a net grown by earlier
    // joins can be reached elsewhere.
    if (to && Math.hypot(to[0] - pts[pts.length - 2], to[1] - pts[pts.length - 1]) < grid.p * 2.5) pts.push(to[0], to[1]);
    return pts;
  };
  /** Lay a found path as a trace and give its cells to the net; the trace's index, or -1. */
  const lay = (path: number[], net: number, width: number, r: number, from?: [number, number], to?: [number, number]): number => {
    for (const c of path) grid.mark(c, r, net);
    grid.alongside(path, r);
    const pts = pointsOf(path, from, to);
    if (pts.length < 4) return -1;
    traces.push({ pts, width, net });
    laid.set(traces.length - 1, { path, net, r, from, to });
    return traces.length - 1;
  };

  const cellOf = (x: number, y: number) => {
    const i = grid.i(x), j = grid.j(y);
    return i < 0 || j < 0 || i >= grid.W || j >= grid.H ? -1 : j * grid.W + i;
  };
  const reachOf = (dist: number) => Math.ceil((3 + dist * 0.35) / p);
  /** How many cells a wide trace runs thin by a pin, and how thin: the widest that needs no clearance. */
  const neck = (r: number) => (r > 0 ? Math.max(2, Math.ceil(0.8 / p)) : 0);
  const thin = Math.min(0.44, Math.max(0.15, p - 0.05));
  const hopCost = HOP_COST / p;
  /**
   * Lay a path from pad to pad or via, necked down to a thin trace (or `wa` and `wb` wide) where
   * it is within `na` cells of where it starts or `nb` of its goal. The index of its main trace, or -1.
   */
  const layNecked = (path: number[], net: number, width: number, r: number, na: number, nb: number, from?: [number, number], to?: [number, number], wa = thin, wb = thin): number => {
    if (!na && !nb) return lay(path, net, width, r, from, to);
    const cheb = (c: number, x: number, y: number) => Math.max(Math.abs((c % grid.W) - grid.i(x)), Math.abs(Math.floor(c / grid.W) - grid.j(y)));
    let h = 0, t = path.length - 1;
    while (h < path.length - 1 && na && from && cheb(path[h + 1], from[0], from[1]) <= na) h++;
    while (t > h && nb && to && cheb(path[t - 1], to[0], to[1]) <= nb) t--;
    if (h > 0) lay(path.slice(0, h + 1), net, Math.min(width, wa), 0, from);
    const main = t > h ? lay(path.slice(h, t + 1), net, width, r, h > 0 ? undefined : from, t < path.length - 1 ? undefined : to) : -1;
    if (t < path.length - 1) lay(path.slice(t), net, Math.min(width, wb), 0, undefined, to);
    return main;
  };

  /**
   * The cell of a pad furthest along its way out that is still its own, where a trace best leaves
   * it; of those, the one on the pad's centre line, where its way out through the courtyard is opened.
   */
  const outerCell = (k: number): number => {
    const pad = pads[k], net = grid.root(pad.net), way = ways[k];
    let best = padCells[k][0], most = -Infinity, off = Infinity;
    for (const c of padCells[k]) {
      const o = grid.owner[c];
      if (o <= 0 || grid.root(o) !== net) continue;
      const dx = grid.x(c % grid.W) - pad.x, dy = grid.y(Math.floor(c / grid.W)) - pad.y;
      const along = way ? dx * way[0] + dy * way[1] : 0, aside = way ? Math.abs(dx * way[1] - dy * way[0]) : 0;
      if (along > most + 1e-6 || (along > most - 1e-6 && aside < off)) [best, most, off] = [c, along, aside];
    }
    return best;
  };
  /** A found path's length, mm, under the board too. */
  const pathLength = (path: number[]): number => {
    let l = 0;
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1], b = path[k];
      l += p * Math.hypot((b % grid.W) - (a % grid.W), Math.floor(b / grid.W) - Math.floor(a / grid.W));
    }
    return l;
  };
  /** Where a found path goes under the board: each k at which path[k] and path[k + 1] are a hop apart. */
  const hopsOf = (path: number[]): number[] => {
    const out: number[] = [];
    for (let k = 0; k + 1 < path.length; k++) {
      const a = path[k], b = path[k + 1];
      if (Math.max(Math.abs((b % grid.W) - (a % grid.W)), Math.abs(Math.floor(b / grid.W) - Math.floor(a / grid.W))) > 1) out.push(k);
    }
    return out;
  };
  /** A via of net `net` on cell c, through both layers. */
  const viaAt = (c: number, net: number) => {
    grid.mark(c, 1, net);
    grid.markUnder(c, 1, net);
    vias.push({ x: grid.x(c % grid.W), y: grid.y(Math.floor(c / grid.W)), d: VIA[0], drill: VIA[1], net });
  };
  /** Take back the last trial via. Its fresh net could only take cells empty on both layers. */
  const discardVia = (c: number) => {
    grid.mark(c, 1, 0);
    grid.markUnder(c, 1, 0);
    vias.pop();
  };
  /**
   * Lay a found path as `layNecked` does; where it goes under the board, a via at either end of
   * the hop and the run between them on the bottom layer. The index of its first trace, or -1.
   */
  const layRoute = (path: number[], net: number, width: number, r: number, na: number, nb: number, from: [number, number], to: [number, number], wa = thin, wb = thin): number => {
    const hops = hopsOf(path);
    if (!hops.length) return layNecked(path, net, width, r, na, nb, from, to, wa, wb);
    let s = 0, first = -1, last = -1;
    for (const k of hops) {
      const t = s === 0 ? layNecked(path.slice(0, k + 1), net, width, r, na, 0, from, undefined, wa) : lay(path.slice(s, k + 1), net, width, r);
      if (s === 0) first = t;
      const a = path[k], b = path[k + 1];
      if (a !== last) viaAt(a, net);
      viaAt(b, net);
      last = b;
      const ai = a % grid.W, aj = Math.floor(a / grid.W), di = Math.sign((b % grid.W) - ai), dj = Math.sign(Math.floor(b / grid.W) - aj);
      for (let mi = ai + di, mj = aj + dj; mj * grid.W + mi !== b; mi += di, mj += dj) grid.markUnder(mj * grid.W + mi, r, net);
      s = k + 1;
    }
    layNecked(path.slice(s), net, width, r, 0, nb, undefined, to, thin, wb);
    return first;
  };
  /** How wide a trace may stay where it meets pad k: as wide as the pad across its way out. */
  const padWidth = (k: number) => Math.max(thin, 2 * (ways[k] ? (ways[k]![0] ? pads[k].hy : pads[k].hx) : Math.min(pads[k].hx, pads[k].hy)));
  /**
   * Wire pad a to pad b. A local link may run at most `detour` times the straight way (and 2 mm
   * more): a designer would take it down a via sooner than round a chip to a pin on its far side.
   * A `full` trace necks down by a pad only as far as the pad is narrower, as power traces do.
   */
  const connect = (a: number, b: number, width = sig, budget = Infinity, outer = false, detour = Infinity, full = false, acceptTop?: (pts: number[]) => boolean): boolean => {
    const A = pads[a], Bp = pads[b];
    const straight = Math.hypot(A.x - Bp.x, A.y - Bp.y);
    if ((stripPorts.has(a) || stripPorts.has(b)) && (A.role !== Bp.role || straight >= passiveReach)) return false;
    const net = grid.root(A.net), to = grid.root(Bp.net);
    if (net === to) return true;
    const start = outer || ways[a] ? outerCell(a) : padCells[a][0];
    if (start === undefined) return false;
    const r = clearance(width, p), n = neck(r);
    let path = grid.search(start, exitOf(a), net, to, [Bp.x, Bp.y], r, reachOf(straight), budget, n, n, escapeOf(a), spreadOf(a));
    // Barred, or far round: a two-layer board goes under what is in the way, through a pair of vias.
    const plain = path ? pathLength(path) : Infinity;
    if (!acceptTop && plain > 1.6 * straight + 2) {
      const under = grid.search(start, exitOf(a), net, to, [Bp.x, Bp.y], r, reachOf(straight), budget, n, n, escapeOf(a), spreadOf(a), hopCost);
      if (under && hopsOf(under).length && pathLength(under) + HOP_COST < plain) path = under;
    }
    if (path && (pathLength(path) > detour * straight + 2 || (acceptTop && !acceptTop(pointsOf(path, [A.x, A.y], [Bp.x, Bp.y]))))) path = null;
    if (!path) {
      routingReport?.unresolved.push([a, b]);
      return false;
    }
    routingReport?.completed.push([a, b]);
    const before = traces.length;
    const t = layRoute(path, net, width, r, n, n, [A.x, A.y], [Bp.x, Bp.y], full ? padWidth(a) : thin, full ? padWidth(b) : thin);
    if (acceptTop) for (let i = before; i < traces.length; i++) traces[i].corridor = traces[i].strip = true;
    if (!acceptTop && t >= 0 && width === sig && A.role === 'sig' && !hopsOf(path).length) pinToPin.push(t);
    grid.join(net, to);
    used[a] = used[b] = 1;
    return true;
  };

  /** Put a via down near (x, y) on net `net`, where there's room; its cell, or -1. */
  const via = (x: number, y: number, net: number, reach = 3): number => {
    const ci = grid.i(x), cj = grid.j(y);
    for (let rr = 0; rr <= reach; rr++)
      for (let dj = -rr; dj <= rr; dj++)
        for (let di = -rr; di <= rr; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== rr) continue;
          const i = ci + di, j = cj + dj;
          if (i < 1 || j < 1 || i >= grid.W - 1 || j >= grid.H - 1) continue;
          const c = j * grid.W + i;
          if (!grid.open(c, 1, net) || !grid.clearUnder(c, 1, net)) continue;
          viaAt(c, net);
          return c;
        }
    return -1;
  };

  /**
   * How one side of a part fans out, alike for all its pins as on real boards: each pin's place
   * along the side, the least gap between pins, which way the dog-bones jog (or not), how long
   * their stubs are, and in how many staggered rows their vias stand where pins are too close
   * for vias side by side. Salts 6131, 6133, 6137.
   */
  const sides = new Map<number, { order: Map<number, number>; jog: number; stub: number; rows: number; lane: number }>();
  const sideOf = (a: number, way: [number, number]) => {
    const pi = pads[a].part, d = dirOf(way), key = pi * 8 + d;
    let s = sides.get(key);
    if (s) return s;
    const vx = -way[1], vy = way[0];
    const across = (k: number) => pads[k].x * vx + pads[k].y * vy;
    const row = parts[pi].pads.filter((k) => ways[k] && dirOf(ways[k]) === d).sort((u, v) => across(u) - across(v));
    let gap = Infinity;
    for (let i = 1; i < row.length; i++) gap = Math.min(gap, across(row[i]) - across(row[i - 1]));
    // Vias need three cells each; a pin between two of a near row's vias needs a fourth to pass.
    const room = 3 * p + 0.05;
    const rows = gap >= room ? 1 : 2 * gap >= room + p ? 2 : 3;
    const h = hash(pi, d, set.seed, 6131);
    s = {
      order: new Map(row.map((k, i) => [k, i])),
      jog: rows > 1 ? 0 : h < 0.4 ? -1 : h < 0.8 ? 1 : 0,
      stub: 0.3 + 0.6 * hash(pi, d, set.seed, 6133) + Math.max(0, amount - 2) * 1.5 * hash(pi, d, set.seed, 6137),
      rows,
      lane: Math.min(1, gap / 2),
    };
    sides.set(key, s);
    return s;
  };

  /** Take pad a down a via a little way off: along its way out, as its side of the part fans out, if it has one. */
  const fanout = (a: number, width = sig): boolean => {
    const A = pads[a], way = ways[a];
    let x: number, y: number;
    if (way) {
      // Dog-bone: straight out, then a short 45° step to the via if the side jogs.
      const [ox, oy] = way, s = sideOf(a, way);
      const d = (Math.abs(ox) > Math.abs(oy) ? A.hx : A.hy) + VIA[0] / 2 + s.stub + (s.order.get(a)! % s.rows) * (3 * p + 0.05);
      const lat = s.jog * Math.min(s.stub + VIA[0] / 2, s.lane);
      x = A.x + ox * d - oy * lat;
      y = A.y + oy * d + ox * lat;
    } else {
      const t = Math.floor(rnd() * 8);
      const ox = DX[t] / Math.hypot(DX[t], DY[t]), oy = DY[t] / Math.hypot(DX[t], DY[t]);
      const d = Math.max(A.hx, A.hy) + 0.9 + rnd() * 1.2;
      const side = rnd() < 0.5 ? -1 : 1;
      x = A.x + ox * d - oy * side * d * 0.4;
      y = A.y + oy * d + ox * side * d * 0.4;
    }
    const vNet = grid.net();
    const c = via(x, y, vNet, 2);
    if (c < 0) return false;
    if (!connect2(a, vNet, [grid.x(c % grid.W), grid.y(Math.floor(c / grid.W))], width)) {
      discardVia(c);
      return false;
    }
    used[a] = 1;
    return true;
  };
  /** Wire pad a to whatever net `to` is, ending at `end`. */
  const connect2 = (a: number, to: number, end: [number, number], width: number): boolean => {
    const A = pads[a];
    const net = grid.root(A.net);
    const start = ways[a] ? outerCell(a) : padCells[a][0];
    if (start === undefined) return false;
    const r = clearance(width, p), n = neck(r);
    const path = grid.search(start, exitOf(a), net, grid.root(to), end, r, reachOf(Math.hypot(A.x - end[0], A.y - end[1])), Infinity, n, 0, escapeOf(a), spreadOf(a));
    if (!path) return false;
    layNecked(path, net, width, r, n, 0, [A.x, A.y], end);
    grid.join(net, to);
    return true;
  };

  /**
   * Length tuning: fold the longest straight run of a trace into a meander that adds about
   * `extra` mm, as boards match the lines of a fast bus. The meander swings to both sides, or
   * to one, as far as the free cells beside the run allow. The length added, or 0.
   */
  const meander = (t: number, extra: number, swing = Infinity): number => {
    const rec = laid.get(t);
    if (!rec) return 0;
    const { path, net, r } = rec;
    const { W } = grid;
    // The longest straight run, short of the corners at its ends.
    let at = -1, run = 0;
    for (let k = 1; k < path.length; ) {
      const d = path[k] - path[k - 1];
      let e = k;
      while (e + 1 < path.length && path[e + 1] - path[e] === d) e++;
      if (e - k + 1 > run) [at, run] = [k - 1, e - k + 1];
      k = e + 1;
    }
    if (at < 0) return 0;
    // Its direction in cells, and square to it; a diagonal step is a cell and a half long.
    const di = (path[at + 1] % W) - (path[at] % W), dj = Math.round((path[at + 1] - path[at] - di) / W);
    const pi = -dj, pj = di;
    const unit = di && dj ? Math.SQRT2 * p : p;
    const pitch = Math.max(2, Math.round(0.8 / unit)), most = Math.min(swing, Math.max(1, Math.round(1.2 / unit)));
    const s0 = at + 1, s1 = at + run - 1;
    if (s1 - s0 < pitch) return 0;
    // How far each cell of the run can swing either way. Off the axes, every cell round a swing
    // must be free, so that no diagonal step squeezes past another net's corner.
    const rim = di && dj ? r + 1 : r;
    const room = (c: number, side: number): number => {
      let n = 0;
      const i = c % W, j = (c - i) / W;
      for (let q = 1; q <= most; q++) {
        const ii = i + side * q * pi, jj = j + side * q * pj;
        if (ii < 1 || jj < 1 || ii >= W - 1 || jj >= grid.H - 1 || !grid.open(jj * W + ii, rim, net)) break;
        n = q;
      }
      return n;
    };
    const up: number[] = [], dn: number[] = [];
    for (let m = s0; m <= s1; m++) {
      up.push(room(path[m], 1));
      dn.push(room(path[m], -1));
    }
    // The option that adds the most, up to what is asked: both sides, or one, at each swing.
    let best = { added: 0, m0: 0, legs: 0, hi: 0, lo: 0 };
    for (let a = most; a >= 1; a--)
      for (const [hi, lo] of [[a, -a], [a, 0], [-a, 0]]) {
        const fits = (m: number) => (Math.max(hi, lo) <= up[m] || Math.max(hi, lo) <= 0) && (-Math.min(hi, lo) <= dn[m] || Math.min(hi, lo) >= 0);
        // The longest stretch of the run with room for this swing.
        let w0 = 0, wl = 0;
        for (let m = 0, start = 0; m <= up.length; m++) {
          if (m < up.length && fits(m)) continue;
          if (m - start > wl) [w0, wl] = [start, m - start];
          start = m + 1;
        }
        let legs = Math.floor((wl - 1) / pitch) + 1;
        const swing = Math.abs(hi - lo) * unit;
        const two = lo !== 0;
        // Legs needed: both sides add a full swing per leg but the first and last, which add half.
        const need = two ? Math.ceil(extra / swing) + 1 : 2 * Math.ceil(extra / (2 * swing));
        legs = Math.min(legs, need);
        if (!two) legs -= legs % 2;
        if (legs < 2) continue;
        const added = two ? (legs - 1) * swing : legs * swing;
        if (Math.min(added, extra) > Math.min(best.added, extra) + 1e-6) best = { added, m0: w0 + Math.floor((wl - 1 - (legs - 1) * pitch) / 2), legs, hi, lo };
      }
    if (!best.legs) return 0;
    const { m0, legs, hi, lo } = best;
    const shift = (c: number, q: number) => c + q * (pj * W + pi);
    const out = path.slice(0, s0 + m0 + 1);
    let level = 0;
    for (let L = 0; L < legs; L++) {
      const m = s0 + m0 + L * pitch;
      const next = L === legs - 1 ? 0 : L % 2 ? lo : hi;
      for (let q = level + Math.sign(next - level); q !== next + Math.sign(next - level); q += Math.sign(next - level)) out.push(shift(path[m], q));
      level = next;
      if (L < legs - 1) for (let k = 1; k <= pitch; k++) out.push(shift(path[m + k], level));
    }
    out.push(...path.slice(s0 + m0 + (legs - 1) * pitch + 1));
    for (const c of out) grid.mark(c, r, net);
    grid.alongside(out, r);
    rec.path = out;
    traces[t].pts = pointsOf(out, rec.from, rec.to);
    return best.added;
  };
  /** Meander the shorter lines of a bus to the length of its longest, each swinging at most `swing` cells. */
  const match = (lines: number[], swing = Infinity) => {
    const lengths = lines.map((t) => lengthOf(traces[t].pts));
    const longest = Math.max(...lengths);
    lines.forEach((t, k) => {
      tuned.add(t);
      if (longest - lengths[k] > p * 2) meander(t, longest - lengths[k], swing);
    });
  };

  /** Signal traces from pin to pin, which length tuning may lengthen, and the lines of matched buses, which it leaves be. */
  const pinToPin: number[] = [];
  const tuned = new Set<number>();

  const isChip = (part: Part) => !PASSIVE_PARTS.has(part.kind);
  const keep = (salt: number, k: number, share: number, x: number, y: number) => hash(k, set.seed, salt) < share * amountAt(x, y);

  // Place the copper reserved with each assembly before discretionary routing.
  const bound = new Uint8Array(pads.length);
  for (const group of assemblies)
    for (const c of group.connections) {
      grid.join(pads[c.from].net, pads[c.to].net);
      bound[c.from] = bound[c.to] = used[c.from] = used[c.to] = 1;
      for (let i = 2; i < c.pts.length; i += 2) {
        const x = c.pts[i - 2],
          y = c.pts[i - 1],
          dx = c.pts[i] - x,
          dy = c.pts[i + 1] - y;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (p * 0.45)));
        const r = c.width / 2 + 0.22;
        for (let j = 0; j <= steps; j++) {
          const px = x + (dx * j) / steps,
            py = y + (dy * j) / steps;
          grid.block(px - r, py - r, px + r, py + r);
        }
      }
      routingReport?.completed.push([c.from, c.to]);
      const net = pads[c.from].net;
      if (c.bridge) {
        const [ax, ay, bx, by] = c.bridge;
        for (const [x, y] of [
          [ax, ay],
          [bx, by],
        ])
          vias.push({ x, y, d: VIA[0], drill: VIA[1], net });
        // The run under the board between them, and the vias themselves.
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (p * 0.45)));
        for (let j = 0; j <= steps; j++) {
          const g = cellOf(ax + ((bx - ax) * j) / steps, ay + ((by - ay) * j) / steps);
          if (g >= 0) grid.markUnder(g, j === 0 || j === steps ? 1 : 0, net);
        }
      }
      for (const pts of topPaths(c)) traces.push(group.onStrip ? { pts, width: c.width, net, strip: true } : { pts, width: c.width, net });
    }

  for (let i = 0; i < bound.length; i++) if (bound[i]) for (const c of [...padCells[i], ...lanes[i]]) grid.owner[c] = -1;
  // Reserved copper keeps the corners its recipe planned, unless every corner is to curve.
  const planned = traces.length;

  /** Open the margin of a pin's courtyard beyond its pad, as boards do where a trace leaves a pin; noted in `held`. */
  const unwall = (k: number, held: number[]) => {
    const pad = pads[k], part = parts[pad.part];
    if (!pad.out) return;
    const [dx, dy] = pad.out;
    const slack = Math.max(0, p / 2 - 0.25);
    const extent = Math.abs(dx) > 0.5 ? part.cx : part.cy;
    const far = extent + slack - (dx * (pad.x - part.x) + dy * (pad.y - part.y));
    for (let d = 0; d <= far + p / 2; d += p / 3) {
      const x0 = pad.x + dx * d, y0 = pad.y + dy * d;
      const c = cellOf(x0, y0);
      if (c < 0 || grid.owner[c] !== -1) continue;
      const x = grid.x(c % grid.W), y = grid.y(Math.floor(c / grid.W));
      if (Math.abs(x) >= hw - edge || Math.abs(y) >= hh - edge || Math.abs(x - part.x) > part.cx + slack || Math.abs(y - part.y) > part.cy + slack) continue;
      if (keepClear?.(x, y) || art?.hits(x - p / 2, y - p / 2, x + p / 2, y + p / 2)) continue;
      held.push(c, -1);
      grid.owner[c] = 0;
    }
  };
  const rewall = (held: number[]) => {
    for (let k = held.length - 2; k >= 0; k -= 2) if (grid.owner[held[k]] === 0) grid.owner[held[k]] = held[k + 1];
    held.length = 0;
  };
  /**
   * The cells a free pad gets out to, its courtyard's margin opened: up to `most` cells of open
   * board or its own net, four ways, each stamped in `seen`. None if the pad isn't free.
   */
  const seen = new Int32Array(grid.owner.length);
  let stamp = 0;
  const reach = (k: number, most: number): number[] => {
    const c0 = cellOf(pads[k].x, pads[k].y);
    if (used[k] || bound[k] || c0 < 0 || grid.owner[c0] <= 0 || grid.root(grid.owner[c0]) !== grid.root(pads[k].net)) return [];
    const held: number[] = [];
    unwall(k, held);
    const net = grid.root(pads[k].net), got = padCells[k].slice();
    stamp++;
    for (const c of got) seen[c] = stamp;
    for (let h = 0; h < got.length && got.length < most; h++)
      for (const d of [1, -1, grid.W, -grid.W]) {
        const f = got[h] + d;
        if (f < 0 || f >= seen.length || seen[f] === stamp) continue;
        const o = grid.owner[f];
        if (o !== 0 && (o < 0 || grid.root(o) !== net)) continue;
        seen[f] = stamp;
        got.push(f);
      }
    rewall(held);
    return got;
  };
  /** Whether a pad is free and gets out to open board. */
  const free = (k: number, room = 40) => reach(k, room).length >= room;
  // Circuit motifs, wired before anything else claims their pins: what every real board has
  // round its processor, its regulators and its fast connectors. Parts in a motif are left out
  // of decoupling and the passives' links after; pads in `noTap` feed no supply rail.
  const motif = new Uint8Array(parts.length);
  const noTap = new Uint8Array(pads.length);
  /** Room between two parts' courtyards, mm: the larger of the gaps along x and along y. */
  const gapOf = (u: Part, v: Part) => Math.max(0, Math.abs(u.x - v.x) - u.cx - v.cx, Math.abs(u.y - v.y) - u.cy - v.cy);
  /** Whether pad k is free to wire: unused, not reserved and still owning its cell. */
  const spare = (k: number) => !used[k] && !bound[k] && padCells[k].length > 0 && grid.owner[padCells[k][0]] > 0 && grid.root(grid.owner[padCells[k][0]]) === grid.root(pads[k].net);
  const near = (k: number, x: number, y: number) => Math.hypot(pads[k].x - x, pads[k].y - y);
  /** Chips a crystal or a connector's data lines may serve. */
  const HOSTS = new Set(['gull', 'qfn', 'bga', 'dip', 'zif']);
  const isLoad = (part: Part) => (part.kind === 'chip' && part.size[3] === CAP) || part.kind === 'disc' || part.kind === 'film';
  /**
   * The free pins of a side of `part`, the side whose way out faces (x, y) best, in order across
   * the line from (x, y) to the part, a cell apart at least: on a coarse grid close pins share a
   * cell, and a pin whose neighbours took the cells before its toe gets out to nowhere.
   */
  const rowFacing = (part: Part, x: number, y: number): number[] => {
    const d = Math.hypot(x - part.x, y - part.y) || 1, ux = (x - part.x) / d, uy = (y - part.y) / d;
    const face = faceToward(part, pads, x, y);
    if (!face) return [];
    const across = (k: number) => -pads[k].x * uy + pads[k].y * ux;
    const row: number[] = [];
    for (const k of part.pads.filter((k) => pads[k].out?.[0] === face![0] && pads[k].out?.[1] === face![1] && pads[k].role === 'sig' && spare(k) && free(k, 10)).sort((u, v) => across(u) - across(v)))
      if (!row.length || Math.abs(across(k) - across(row[row.length - 1])) >= p - 1e-6) row.push(k);
    return row;
  };
  /** Pairs of neighbouring free signal pins of `host` facing (x, y), nearest it first: the pins a crystal or a pair of data lines meets. */
  const pinPairs = (host: Part, x: number, y: number): [number, number][] => {
    const row = rowFacing(host, x, y);
    const out: [number, number][] = [];
    for (let i = 1; i < row.length; i++) out.push([row[i - 1], row[i]]);
    const cost = ([u, v]: [number, number]) => near(u, x, y) + near(v, x, y);
    return out.sort((u, v) => cost(u) - cost(v));
  };
  /**
   * A motif's lines, taken back whole if one fails: what they change, noted. The margins of the
   * pins `ends` open for the while, closed again after anything taken back.
   */
  const attempt = (ends: number[], lay: () => boolean): boolean => {
    const held: number[] = [];
    for (const k of ends) unwall(k, held);
    const t0 = traces.length, v0 = vias.length, log: number[] = [], parent = grid.parent.slice(), was = used.slice(), ptp = pinToPin.length, rep = routingReport?.completed.length ?? 0;
    grid.log = log;
    const ok = lay();
    grid.log = null;
    if (ok) {
      rewall(held);
      return true;
    }
    grid.undo(log);
    for (let t = t0; t < traces.length; t++) laid.delete(t);
    traces.length = t0;
    vias.length = v0;
    grid.parent.length = 0;
    grid.parent.push(...parent);
    used.set(was);
    pinToPin.length = ptp;
    if (routingReport) routingReport.completed.length = rep;
    rewall(held);
    return false;
  };

  /**
   * A straight stub between two pads facing each other across a gap of at most 1.5 mm, where a
   * coarse grid leaves no way between them; only over open board, rims or their own copper.
   */
  const stub = (a: number, b: number): boolean => {
    const A = pads[a], B = pads[b], na = grid.root(A.net), nb = grid.root(B.net);
    if (na === nb) return true;
    for (const along of [true, false]) {
      const [ac, bc, ah, bh] = along ? [A.x, B.x, A.hx, B.hx] : [A.y, B.y, A.hy, B.hy];
      const [al, bl, alh, blh] = along ? [A.y, B.y, A.hy, B.hy] : [A.x, B.x, A.hx, B.hx];
      const lo = Math.max(al - alh, bl - blh), hi = Math.min(al + alh, bl + blh), gap = Math.abs(ac - bc) - ah - bh;
      if (gap < 0 || gap > 1.5 || hi - lo < sig) continue;
      const m = (lo + hi) / 2, cells: number[] = [];
      for (let t = 0, n = Math.ceil(Math.abs(bc - ac) / (p / 3)); t <= n; t++) {
        const v = ac + ((bc - ac) * t) / n, c = along ? cellOf(v, m) : cellOf(m, v);
        if (c < 0) return false;
        const o = grid.owner[c];
        if (o > 0 && grid.root(o) !== na && grid.root(o) !== nb) return false;
        cells.push(c);
      }
      for (const c of cells) grid.mark(c, 0, na);
      traces.push({ pts: along ? [ac, m, bc, m] : [m, ac, m, bc], width: sig, net: na });
      grid.join(na, nb);
      used[a] = used[b] = 1;
      return true;
    }
    return false;
  };

  // Crystals: two short traces to neighbouring pins of the processor beside them, and each load
  // capacitor from a crystal pin to a ground via. The capacitors stand against the crystal's
  // ends, so they are joined first and the processor's traces may end on them. Salt 6163.
  parts.forEach((part, pi) => {
    if (part.kind !== 'crystal' || part.pads.length !== 2 || !part.pads.every(spare) || !keep(6163, pi, 0.9, part.x, part.y)) return;
    let host: Part | null = null, room = 4;
    for (const q of parts) if (HOSTS.has(q.kind) && q.pads.length >= 14 && gapOf(part, q) < room) [host, room] = [q, gapOf(part, q)];
    const choices = host ? pinPairs(host, part.x, part.y).slice(0, 3) : [];
    if (!host || !choices.length) return;
    // The load capacitors at its ends: the nearer pad to the crystal's, the other to ground after.
    const loads: [number, number][] = [];
    for (const [qi, q] of parts.entries()) {
      if (motif[qi] || !isLoad(q) || q.pads.length !== 2 || !q.pads.every(spare) || gapOf(part, q) > 2) continue;
      const xs = q.pads.map((k) => Math.min(...part.pads.map((e) => near(k, pads[e].x, pads[e].y))));
      const [inner, outer] = xs[0] <= xs[1] ? q.pads : [q.pads[1], q.pads[0]];
      const end = part.pads.slice().sort((u, v) => near(inner, pads[u].x, pads[u].y) - near(inner, pads[v].x, pads[v].y))[0];
      if (attempt([inner, end], () => connect(inner, end, sig, 3000, false, 3)) || stub(inner, end)) loads.push([qi, outer]);
    }
    // Pins and pads in the same order across the way between them, so the two traces never
    // cross; failing that, the other way round. Each runs from its pin to the crystal's node.
    const d = Math.hypot(host.x - part.x, host.y - part.y) || 1, ux = (host.x - part.x) / d, uy = (host.y - part.y) / d;
    const across = (k: number) => -pads[k].x * uy + pads[k].y * ux;
    const [e0, e1] = part.pads.slice().sort((u, v) => across(u) - across(v));
    const wired = choices.some((pins) => {
      pins.sort((u, v) => across(u) - across(v));
      const tries: [number, number][][] = [[[pins[0], e0], [pins[1], e1]], [[pins[1], e0], [pins[0], e1]]];
      return tries.some((pairs) => attempt([...part.pads, ...pins], () => pairs.every(([a, b]) => connect(a, b, sig, 6000, false, 2.5))));
    });
    if (!wired && !loads.length) return;
    motif[pi] = 1;
    for (const [qi, outer] of loads) {
      if (spare(outer)) fanout(outer);
      motif[qi] = 1;
      for (const k of parts[qi].pads) noTap[k] = 1;
    }
  });

  // Power stages: a switching regulator's chip, inductor, catch diode and capacitors, or a linear
  // regulator's, joined by short, wide traces, 0.8 to 1.5 mm as the parts are large. A stage's
  // output feeds the supply rails; its input and switching node do not. Salt 6167.
  {
    const COILS = new Set(['inductor', 'drum-inductor', 'toroid']);
    const isBulk = (q: Part) => (q.kind === 'chip' && q.size[3] === CAP && q.size[0] >= 3) || q.kind === 'can' || q.kind === 'radial' || q.kind === 'tantalum';
    const isDiode = (q: Part) => q.kind === 'diode' || (q.kind === 'axial' && q.size[3] === 1);
    const isSwitcher = (q: Part) => (q.kind === 'gull' && q.pads.length === 8) || q.kind === 'sot223';
    const isLinear = (q: Part) => q.kind === 'to220' || q.kind === 'dpak';
    parts.forEach((host, hi) => {
      const coil = COILS.has(host.kind);
      if ((!coil && !isLinear(host)) || motif[hi] || !keep(6167, hi, 0.9, host.x, host.y)) return;
      // The stage: parts of these kinds standing within 2 mm of it, or of each other.
      const stage = [hi];
      for (let h = 0; h < stage.length && stage.length < 8; h++)
        parts.forEach((q, qi) => {
          if (stage.includes(qi) || motif[qi] || gapOf(parts[stage[h]], q) > 2) return;
          if (isBulk(q) || (coil && (isDiode(q) || isSwitcher(q)))) stage.push(qi);
        });
      const chipAt = coil ? stage.find((qi) => isSwitcher(parts[qi])) : hi;
      if (chipAt === undefined || stage.length < 2) return;
      const reg = parts[chipAt];
      const size = host.kind === 'inductor' ? host.size[0] : host.kind === 'drum-inductor' ? 8 : host.kind === 'toroid' ? 11 : 9;
      const wide = (0.8 + 0.7 * Math.min(1, Math.max(0, (size - 5) / 7))) * set.traceWidth;
      // As wide as fits: the full width, else a supply trace's, else a branch's.
      const link = (a: number, b: number) => spare(a) && [wide, Math.min(wide, pwr), Math.min(wide, branch)].some((w) => attempt([a, b], () => connect(a, b, w, 6000, false, 2.5, true)));
      // Input and output: the regulator's supply pin, and its last pin or the inductor's far end.
      const vout = coil ? host.pads[1] : reg.pads[2];
      const vinAt = coil ? reg.pads.find((k) => pads[k].role === 'pwr') : reg.pads[0];
      if (coil) {
        // The switching node: a pin of the chip to the inductor's near end, the diode onto it.
        const sw = host.pads[0];
        const facing = (k: number) => !pads[k].out || (pads[sw].x - pads[k].x) * pads[k].out![0] + (pads[sw].y - pads[k].y) * pads[k].out![1] > 0;
        const pin = reg.pads.filter((k) => pads[k].role === 'sig' && spare(k)).sort((u, v) => +facing(v) - +facing(u) || near(u, pads[sw].x, pads[sw].y) - near(v, pads[sw].x, pads[sw].y))[0];
        if (pin === undefined || !link(pin, sw)) return;
        for (const qi of stage)
          if (isDiode(parts[qi])) {
            const [kd, ka] = parts[qi].pads.slice().sort((u, v) => near(u, pads[sw].x, pads[sw].y) - near(v, pads[sw].x, pads[sw].y));
            if (link(kd, sw) && spare(ka)) fanout(ka, pwr);
          }
      }
      // Capacitors: each to the input or the output, whichever its supply end is nearer, the other end to ground.
      for (const qi of stage) {
        const q = parts[qi];
        if (!isBulk(q)) continue;
        const [pp, gp] = q.pads;
        const to = vinAt !== undefined && near(pp, pads[vinAt].x, pads[vinAt].y) < near(pp, pads[vout].x, pads[vout].y) ? vinAt : vout;
        if (!link(pp, to)) continue;
        if (spare(gp)) fanout(gp, pwr);
        motif[qi] = 1;
        if (to !== vout) noTap[pp] = noTap[gp] = 1;
      }
      for (const qi of stage) {
        if (!isBulk(parts[qi])) motif[qi] = 1;
        if (!isBulk(parts[qi])) for (const k of parts[qi].pads) if (k !== vout) noTap[k] = 1;
      }
    });
  }

  // Differential pairs: the data lines of USB and Ethernet connectors to neighbouring pins of the
  // chip they serve, run side by side at a fixed gap, the shorter meandered a little to match.
  // Salt 6173.
  {
    const PAIRS: Record<string, number> = { usbc: 1, usba: 1, rj45: 3 };
    const gap = Math.max(1, Math.round(0.5 / p));
    parts.forEach((conn, ci) => {
      const count = PAIRS[conn.kind];
      if (!count || !keep(6173, ci, 0.8, conn.x, conn.y)) return;
      // Neighbouring pins from the middle of its row, a pin between pairs as on a jack's pairs.
      const o = pads[conn.pads[0]].out ?? [0, 0];
      const row = rowFacing(conn, conn.x + o[0] * 10, conn.y + o[1] * 10);
      const mid = (row.length >> 1) - 1;
      for (const at of [mid, mid - 3, mid + 3].slice(0, count)) {
        if (at < 0 || at + 1 >= row.length) continue;
        const ends = [row[at], row[at + 1]];
        if (!ends.every(spare)) continue;
        const mx = (pads[ends[0]].x + pads[ends[1]].x) / 2, my = (pads[ends[0]].y + pads[ends[1]].y) / 2, way = pads[ends[0]].out;
        // The chip it serves: the nearest within 40 mm that lies ahead of the connector.
        let host: Part | null = null, hd = 40;
        for (const q of parts) {
          const d = Math.hypot(q.x - mx, q.y - my);
          if (!HOSTS.has(q.kind) || q.pads.length < 8 || d >= hd || (way && ((q.x - mx) * way[0] + (q.y - my) * way[1]) / d < 0.3)) continue;
          [host, hd] = [q, d];
        }
        const pins = host && pinPairs(host, mx, my)[0];
        if (!host || !pins) continue;
        const ux = (host.x - mx) / hd, uy = (host.y - my) / hd;
        const across = (k: number) => -pads[k].x * uy + pads[k].y * ux;
        ends.sort((u, v) => across(u) - across(v));
        pins.sort((u, v) => across(u) - across(v));
        /**
         * A line of the pair: its longest piece, or -1. Found keeping `room` cells clear either
         * side, so that its partner has room beside it, but laid as any signal trace.
         */
        const line = (a: number, b: number, room: number): number => {
          const A = pads[a], Bp = pads[b], net = grid.root(A.net), to = grid.root(Bp.net);
          const r = clearance(sig, p), n = Math.max(neck(r), room ? room + 1 : 0), straight = Math.hypot(A.x - Bp.x, A.y - Bp.y);
          const path = grid.search(outerCell(a), exitOf(a), net, to, [Bp.x, Bp.y], Math.max(r, room), reachOf(straight), 20000, n, n, escapeOf(a), spreadOf(a));
          if (!path || pathLength(path) > 1.8 * straight + 2) return -1;
          const t0 = traces.length;
          layNecked(path, net, sig, r, neck(r), neck(r), [A.x, A.y], [Bp.x, Bp.y]);
          // Every piece too short to keep: nothing was laid, so there is no line to pair with.
          if (traces.length === t0) return -1;
          grid.join(net, to);
          used[a] = used[b] = 1;
          routingReport?.completed.push([a, b]);
          let main = t0;
          for (let t = t0; t < traces.length; t++) if (lengthOf(traces[t].pts) > lengthOf(traces[main].pts)) main = t;
          return main;
        };
        /** The pair, line `f` first and the other drawn hard to the cells `gap` from it, or one more where it runs at 45°, on a pull field of its own. */
        const coupled = (f: number) => {
          // The partner's pin and end keep their ways out while the first line is found.
          const kept: number[] = [];
          for (const k of [ends[1 - f], pins[1 - f]]) {
            const way = ways[k];
            if (!way) continue;
            const d = dirOf(way), c0 = outerCell(k), i0 = c0 % grid.W, j0 = (c0 - i0) / grid.W;
            for (let n = 1; n <= gap + 1; n++) {
              const i = i0 + DX[d] * n, j = j0 + DY[d] * n, c = j * grid.W + i;
              if (i < 0 || j < 0 || i >= grid.W || j >= grid.H || grid.owner[c] !== 0) continue;
              grid.owner[c] = grid.root(pads[k].net);
              kept.push(c);
            }
          }
          let first = line(ends[f], pins[f], gap);
          if (first < 0) first = line(ends[f], pins[f], 0);
          for (const c of kept) grid.owner[c] = 0;
          if (first < 0) return false;
          const bundle = grid.bundle, hug = grid.hug.slice(), { W } = grid;
          grid.hug.fill(0);
          grid.bundle = 0.9;
          for (const c of laid.get(first)?.path ?? []) {
            const i = c % W, j = (c - i) / W;
            for (let dj = -gap - 1; dj <= gap + 1; dj++)
              for (let di = -gap - 1; di <= gap + 1; di++) {
                const ii = i + di, jj = j + dj, d = Math.max(Math.abs(di), Math.abs(dj));
                if (d >= gap && ii >= 0 && jj >= 0 && ii < W && jj < grid.H) grid.hug[jj * W + ii] = Math.max(grid.hug[jj * W + ii], d === gap ? 1 : 0.8);
              }
          }
          const second = line(ends[1 - f], pins[1 - f], 0);
          grid.hug.set(hug);
          grid.bundle = bundle;
          if (second < 0) return false;
          const mains = [first, second];
          for (const t of mains) grid.alongside(laid.get(t)?.path ?? [], 0);
          // The shorter line meanders by what it lacks, in small swings beside its partner.
          const [l0, l1] = mains.map((t) => lengthOf(traces[t].pts));
          if (Math.abs(l0 - l1) > 2 * p) meander(mains[l0 < l1 ? 0 : 1], Math.abs(l0 - l1), Math.max(1, Math.round(0.4 / p)));
          for (const t of mains) tuned.add(t);
          return true;
        };
        if (!attempt([...ends, ...pins], () => coupled(0))) attempt([...ends, ...pins], () => coupled(1));
      }
    });
  }

  // Who talks to whom: the chips and connectors as a tree, as a real design's block diagram
  // is. Chips of 40 pins and more are processors, the tree's hubs; where none stands within 35 mm
  // the largest chip there stands in as its region's controller, and hubs join the nearest larger
  // hub. Every other chip, connector or control talks to the nearest chip a step nearer its hub
  // and not far off the way there: a connector to the interface chip beside it, a logic chip to
  // the next of its chain. Long lines and buses between chips follow the tree. Salt 6179.
  const nodes = parts.map((_, i) => i).filter((i) => isChip(parts[i]) && parts[i].pads.filter((k) => pads[k].role === 'sig').length >= 3);
  const partDist = (u: number, v: number) => Math.hypot(parts[u].x - parts[v].x, parts[u].y - parts[v].y);
  const isHub = new Uint8Array(parts.length);
  const hubs: number[] = [];
  for (const i of nodes.filter((i) => HOSTS.has(parts[i].kind) && !parts[i].face).sort((u, v) => parts[v].pads.length - parts[u].pads.length || hash(u, set.seed, 6179) - hash(v, set.seed, 6179))) {
    if (parts[i].pads.length < 40 && hubs.some((h) => partDist(i, h) < 35)) continue;
    isHub[i] = 1;
    hubs.push(i);
  }
  // A deck's link carries a board's traffic to the deck. On a board with no processor of its own,
  // as a carrier under a processor module is, the link stands in as its main hub, the largest first;
  // elsewhere it talks to the main processor, as a connector does.
  const isLink = (i: number) => LINK_PART_KINDS.has(parts[i].kind);
  if (!hubs.some((h) => parts[h].pads.length >= 40)) {
    const links = nodes.filter(isLink).sort((u, v) => parts[u].pads.length - parts[v].pads.length || v - u);
    for (const i of links) {
      isHub[i] = 1;
      hubs.unshift(i);
    }
  }
  /** The part each talks to, a step nearer its hub, and its hub: -1 for none. */
  const upTo = new Int32Array(parts.length).fill(-1), hubOf = new Int32Array(parts.length).fill(-1);
  const hubDist = new Float64Array(parts.length).fill(Infinity);
  for (const i of nodes)
    for (const h of hubs)
      if (partDist(i, h) < hubDist[i]) [hubOf[i], hubDist[i]] = [h, partDist(i, h)];
  hubs.forEach((h, n) => {
    for (const g of hubs.slice(0, n)) if (upTo[h] < 0 || partDist(h, g) < partDist(h, upTo[h])) upTo[h] = g;
  });
  for (const i of nodes) {
    if (isHub[i] || hubOf[i] < 0) continue;
    upTo[i] = hubOf[i];
    for (const j of nodes)
      if (j !== i && HOSTS.has(parts[j].kind) && !parts[j].face && hubOf[j] === hubOf[i] && hubDist[j] < hubDist[i] - 3 && partDist(i, j) + hubDist[j] < 1.3 * hubDist[i] && partDist(i, j) < partDist(i, upTo[i])) upTo[i] = j;
  }
  const talks = (u: number, v: number) => upTo[u] === v || upTo[v] === u;
  /** Whether two parts talk, or one is the other's hub. */
  const kin = (u: number, v: number) => talks(u, v) || hubOf[u] === v || hubOf[v] === u;

  // Facing pin banks share their ordering, escapes and spacing in both routing passes.
  const busy = new Map<number, number>();
  const room = (i: number) => (busy.get(i) ?? 0) < (isHub[i] ? 4 : 3);
  const facingBus = (a: number, b: number, d: number, want: number, acceptTop?: (pts: number[]) => boolean): number => {
    const A = parts[a], Bp = parts[b];
    const ux = (Bp.x - A.x) / d, uy = (Bp.y - A.y) / d;
    // Free signal pins of the one side of each part that faces the other best, a cell apart at
    // least, in order across the line between the parts: a bus taking pins round a corner wraps it.
    const across = (k: number) => -pads[k].x * uy + pads[k].y * ux;
    const facingPins = (part: Part, to: Part, sx: number, sy: number) => {
      const row = rowFacing(part, to.x, to.y);
      return row.length && pads[row[0]].out![0] * sx + pads[row[0]].out![1] * sy > 0.6 ? row.sort((u, v) => across(u) - across(v)) : [];
    };
    const pa = facingPins(A, Bp, ux, uy), pb = facingPins(Bp, A, -ux, -uy);
    const n = Math.min(pa.length, pb.length, want);
    if (n < 1) {
      if (acceptTop && want > 0 && corridors) corridors.withoutPins.push({
        parts: [a, b],
        causes: [pa.length ? null : shortage(A, Bp), pb.length ? null : shortage(Bp, A)],
      });
      return 0;
    }
    // From the middle of each row.
    const pick = (sorted: number[]) => {
      const start = Math.max(0, Math.floor((sorted.length - n) / 2));
      return sorted.slice(start, start + n);
    };
    const la = pick(pa), lb = pick(pb);
    let made = 0;
    const lines: number[] = [];
    // The middle line first, then outwards on either side in turn, each drawn hard to run beside
    // the bus's lines already laid (on a pull field of the bus's own, added to the board's after),
    // so the bus holds together as a ribbon instead of drifting apart line by line.
    const bundle = grid.bundle, hug = n > 1 ? grid.hug.slice() : null;
    if (hug) {
      grid.bundle = 0.8;
      grid.hug.fill(0);
    }
    const order: number[] = [];
    for (let i = 0, m = (n - 1) >> 1; order.length < n; i++) for (const k of i ? [m + i, m - i] : [m]) if (k >= 0 && k < n) order.push(k);
    for (const k of order) {
      const before = traces.length;
      // Each pin's margin opened for its line, as spreading buses do; a line may run at most twice the straight way.
      const held: number[] = [];
      unwall(la[k], held);
      unwall(lb[k], held);
      if (acceptTop && corridors) corridors.attempted++;
      if (connect(la[k], lb[k], sig, acceptTop ? 4000 : Infinity, true, acceptTop ? 1.5 : 2, false, acceptTop)) made++;
      else if (acceptTop) corridors?.failedPairs.push([la[k], lb[k]]);
      rewall(held);
      if (traces.length > before) lines.push(before);
    }
    if (hug) {
      grid.bundle = bundle;
      for (let c = 0; c < hug.length; c++) grid.hug[c] = bundle ? Math.max(hug[c], grid.hug[c]) : 0;
    }
    // A lane accepted for an image strip must stay inside it during later length matching.
    if (!acceptTop && lines.length >= 2 && hash(a, b, set.seed, 6421) < set.meanders) match(lines);
    if (made) {
      busy.set(a, (busy.get(a) ?? 0) + 1);
      busy.set(b, (busy.get(b) ?? 0) + 1);
    }
    return made;
  };

  /** Why `part` offers no facing pins towards `to`, for the draw lab. */
  const shortage = (part: Part, to: Part): PinShortage => facingSignal(part, pads, to) ?? 'pinsTaken';
  const chips = parts.map((part, i) => ({ part, i })).filter(({ part }) => isChip(part) && part.pads.some((k) => pads[k].out));
  const pairs: { a: number; b: number; d: number; rank: number; strip: number }[] = [];
  const darkTone = 0.68, darkShare = 0.7;
  const reserved = (c: number, x: number, y: number) =>
    c < 0 || !plan.weight[c] || plan.asked?.[c] === POUR || amountAt(x, y) <= 0 ||
    keepClear?.(x, y) || (keepClear !== corridorClear && corridorClear?.(x, y));
  // Check the copper right into both pads, including between grid centres and after corner shaping.
  const clearLine = (pts: number[], within?: (x: number, y: number) => boolean) => {
    let length = 0, dark = 0;
    for (let i = 2; i < pts.length; i += 2) {
      const x0 = pts[i - 2], y0 = pts[i - 1], dx = pts[i] - x0, dy = pts[i + 1] - y0;
      const mm = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(mm / (p / 4)));
      length += mm;
      for (let j = 0; j <= n; j++) {
        const x = x0 + dx * j / n, y = y0 + dy * j / n, c = cellAt(plan, x, y);
        if (reserved(c, x, y) || (within && !within(x, y)) ||
            art?.hits(x - sig / 2, y - sig / 2, x + sig / 2, y + sig / 2)) return false;
        // The source resolves light gaps between strokes which can share a dark plan cell.
        const tone = flow?.toneAt ? flow.toneAt(x, y) : plan.tone[c];
        if (tone !== null && tone <= darkTone) dark += (mm / n) * (j === 0 || j === n ? 0.5 : 1);
      }
    }
    return length > 0 && dark >= darkShare * length;
  };
  // Measure the gap between two pin banks. A strip needs dark ground, open width for the nib
  // and a consistent direction from the picture through the otherwise unoccupied pour.
  const stripScore = (a: number, b: number, d: number) => {
    if (!flow || d < 10 || d > 45) return 0;
    const A = parts[a], B = parts[b], ux = (B.x - A.x) / d, uy = (B.y - A.y) / d;
    if (reserved(cellAt(plan, A.x, A.y), A.x, A.y) || reserved(cellAt(plan, B.x, B.y), B.x, B.y)) return 0;
    const samples = Math.max(5, Math.ceil(d / (3 * p)));
    let dark = 0, clear = 0, along = 0;
    for (let i = 0; i < samples; i++) {
      const at = d * (0.2 + 0.6 * (i + 0.5) / samples), x = A.x + ux * at, y = A.y + uy * at;
      const c = cellAt(plan, x, y);
      if (reserved(c, x, y)) return 0;
      if (plan.zone[c] !== POUR || plan.weight[c] < 0.15 || plan.tone[c] > darkTone) continue;
      dark++;
      const alignment = Math.abs(flow.dx[c] * ux + flow.dy[c] * uy);
      along += flow.strength[c] * Math.max(0, (alignment - 0.75) * 4);
      for (let lane = -1; lane <= 1; lane++) {
        const offset = lane * 2 * p, g = cellOf(x - uy * offset, y + ux * offset);
        if (g >= 0 && grid.owner[g] === 0) clear++;
      }
    }
    const contours = masks?.at('contours', (A.x + B.x) / 2, (A.y + B.y) / 2) ?? set.contours;
    if (dark < darkShare * samples || clear < 1.8 * samples || along < (0.55 - 0.22 * contours) * samples) return 0;
    return d * (along / samples) * (clear / (3 * samples));
  };
  for (let i = 0; i < chips.length; i++)
    for (let j = i + 1; j < chips.length; j++) {
      const a = chips[i].i, b = chips[j].i, d = partDist(a, b);
      const related = kin(a, b), hub = isHub[a] || isHub[b];
      const near = d < (related ? 45 : 25);
      // A controller can also serve a facing part within its 35 mm region along a clear strip.
      if (!near && !(hub && d < 35)) continue;
      const strip = stripScore(a, b, d);
      if (near || strip) pairs.push({ a, b, d, strip, rank: near ? d * (talks(a, b) ? 0.5 : hub ? 0.8 : 1) : Infinity });
    }

  // Route a few of the clearest strips while their pins are free. Only the lane between
  // these two banks receives a discount, and only a top-side route through that lane is kept.
  if (corridors && routingReport) corridors.start = routingReport.completed.length;
  const strips = pairs.filter(pair => pair.strip > 0).sort((a, b) => b.strip - a.strip || a.a - b.a || a.b - b.b);
  if (corridors) corridors.candidates = strips.length;
  const served = new Set<number>();
  let tried = 0;
  for (const pair of strips) {
    const { a, b, d } = pair;
    if (served.has(a) || served.has(b) || (served.size && !stripScore(a, b, d))) continue;
    const A = parts[a], B = parts[b], ux = (B.x - A.x) / d, uy = (B.y - A.y) / d;
    // A pair whose parts don't both face each other with a signal row can't carry a lane, so it costs no try.
    const shortA = facingSignal(A, pads, B), shortB = facingSignal(B, pads, A);
    if (shortA || shortB) {
      corridors?.withoutPins.push({ parts: [a, b], causes: [shortA, shortB] });
      continue;
    }
    if (++tried > 12) break;
    if (corridors) corridors.tries++;
    const width = Math.max(3 * p, Math.min(6, d * 0.18));
    const off = (x: number, y: number) => Math.abs((x - A.x) * uy - (y - A.y) * ux);
    const old: number[] = [];
    const i0 = Math.max(0, grid.i(Math.min(A.x, B.x) - width)), i1 = Math.min(grid.W - 1, grid.i(Math.max(A.x, B.x) + width));
    const j0 = Math.max(0, grid.j(Math.min(A.y, B.y) - width)), j1 = Math.min(grid.H - 1, grid.j(Math.max(A.y, B.y) + width));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = grid.x(i), y = grid.y(j), c = cellAt(plan, x, y);
      if (off(x, y) > width || plan.zone[c] !== POUR || reserved(c, x, y)) continue;
      const g = j * grid.W + i;
      old.push(g, grid.cost[g]);
      grid.cost[g] = 0.75;
    }
    const acceptTop = (pts: number[]) => clearLine(pts, (x, y) => off(x, y) <= width + p);
    const demand = Math.min(amountAt(A.x, A.y), amountAt(B.x, B.y), amountAt((A.x + B.x) / 2, (A.y + B.y) / 2));
    const made = facingBus(a, b, d, Math.min(3, Math.round(demand)), acceptTop);
    for (let i = 0; i < old.length; i += 2) grid.cost[old[i]] = old[i + 1];
    if (made) {
      served.add(a);
      served.add(b);
      pair.rank = Infinity;
    }
  }
  if (corridors && routingReport) corridors.end = routingReport.completed.length;

  // At high Routing, long lines along the tree: from each part to the one it talks to and
  // straight to its hub, as a processor's buses reach every chip it serves, and from connectors
  // and hubs to the main processor, the largest hub. The links nearest the length Routing asks
  // for go first, each from a facing pin with room to get out. Both parts must ask for long lines.
  if (diagnostics && routingReport) diagnostics.start = routingReport.completed.length;
  if (maxRouting > 4) {
    const limit = Math.ceil(48 * (maxRouting - 4) / 8);
    const links: { u: number; v: number; error: number; strength: number }[] = [];
    for (const u of nodes)
      for (const v of new Set([upTo[u], hubOf[u], parts[u].face || isHub[u] || isLink(u) ? hubs[0] ?? -1 : -1])) {
        if (v < 0 || v === u || partDist(u, v) <= 8) continue;
        const routing = local ? Math.min(local.at('routing', parts[u].x, parts[u].y), local.at('routing', parts[v].x, parts[v].y)) : set.routing;
        if (routing <= 4) continue;
        const strength = (routing - 4) / 8;
        const target = 2 * Math.max(hw, hh) * (0.22 + 0.55 * strength);
        links.push({ u, v, error: Math.abs(partDist(u, v) - target), strength });
      }
    links.sort((a, b) => a.error - b.error || a.u - b.u || a.v - b.v);
    const pinToward = (u: number, v: number) => {
      const to = parts[v], d = partDist(u, v), ux = (to.x - parts[u].x) / d, uy = (to.y - parts[u].y) / d;
      let best = -1, bd = Infinity;
      for (const k of parts[u].pads) {
        const o = pads[k].out;
        if (pads[k].role !== 'sig' || !spare(k) || (o && o[0] * ux + o[1] * uy < 0.3)) continue;
        const dist = near(k, to.x, to.y);
        if (dist >= bd) continue;
        if (!free(k, 10)) {
          if (diagnostics) diagnostics.blockedExitChecks++;
          continue;
        }
        best = k;
        bd = dist;
      }
      return best;
    };
    // A link is a line or a few, more at higher Routing (salt 6181).
    let attempts = 0;
    for (const { u, v, strength } of links) {
      const lines = 1 + Math.floor(hash(u, v, set.seed, 6181) * (1 + 2 * strength));
      for (let n = 0; n < lines && attempts < limit; n++) {
        const a = pinToward(u, v), b = pinToward(v, u);
        if (a < 0 || b < 0) break;
        attempts++;
        const held: number[] = [];
        unwall(a, held);
        unwall(b, held);
        const ok = connect(a, b, sig, 6000 + (400 * partDist(u, v)) / p, false, 2);
        rewall(held);
        if (!ok) break;
      }
      if (attempts >= limit) break;
    }
    if (diagnostics) diagnostics.attempted = attempts;
  }
  if (diagnostics && routingReport) diagnostics.end = routingReport.completed.length;

  // Join spare ports of neighbouring assemblies before discretionary fan-outs occupy their exits.
  if (assemblies.length) {
    const bins = new Map<string, { pad: number; group: number }[]>();
    const reach = 8 + 4 * Math.max(0, amount - 2);
    assemblies.forEach((g, group) => {
      for (const k of g.ports) {
        if (used[k]) continue;
        const a = pads[k],
          i = Math.floor(a.x / reach),
          j = Math.floor(a.y / reach);
        let best = -1,
          dist = reach;
        for (let u = i - 1; u <= i + 1; u++)
          for (let v = j - 1; v <= j + 1; v++)
            for (const q of bins.get(u + ',' + v) ?? []) {
              const b = pads[q.pad],
                d = Math.hypot(a.x - b.x, a.y - b.y);
              if (q.group === group || used[q.pad] || a.role !== b.role || d >= dist) continue;
              best = q.pad;
              dist = d;
            }
        if (best >= 0 && connect(k, best)) continue;
        const key = i + ',' + j;
        const bin = bins.get(key) ?? [];
        bin.push({ pad: k, group });
        bins.set(key, bin);
      }
    });
  }

  // A drilled pin can continue on the top layer to a neighbouring signal or supply pin.
  // Give these links room before short fan-outs spend the remaining pad exits.
  if (through) {
    const reach = 12 + 2 * set.routing;
    const bins = new Map<string, number[]>();
    const starts: number[] = [];
    for (const [k, pad] of pads.entries()) {
      if (used[k] || pad.role === 'nc' || grid.owner[padCells[k][0]] !== pad.net || keepClear?.(pad.x, pad.y)) continue;
      const key = Math.floor(pad.x / reach) + ',' + Math.floor(pad.y / reach);
      const bin = bins.get(key) ?? [];
      bin.push(k);
      bins.set(key, bin);
      if (drilled(parts[pad.part])) starts.push(k);
    }
    starts.sort((a, b) => hash(a, set.seed, 6757) - hash(b, set.seed, 6757));
    const limit = Math.min(starts.length, Math.ceil(90 * set.routing));
    for (const k of starts.slice(0, limit)) {
      if (used[k]) continue;
      const a = pads[k], i = Math.floor(a.x / reach), j = Math.floor(a.y / reach);
      // At high routing, leave room for both local links and runs across a group of parts.
      const target = (reach - 12) * hash(k, set.seed, 6761);
      const candidates = [];
      for (let v = j - 1; v <= j + 1; v++)
        for (let u = i - 1; u <= i + 1; u++)
          for (const q of bins.get(u + ',' + v) ?? []) {
            const b = pads[q];
            if (a.part === b.part || a.role !== b.role) continue;
            // Supply and ground runs may branch into a previously connected rail of the same role.
            if (used[q] && (a.role === 'sig' || grid.root(a.net) === grid.root(b.net))) continue;
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (d <= reach) candidates.push({ q, error: Math.abs(d - target) });
          }
      candidates.sort((a, b) => a.error - b.error);
      for (const { q } of candidates.slice(0, 4))
        if (connect(k, q, a.role === 'sig' ? sig : branch, 1600)) break;
    }
  }

  /**
   * Spreading buses, as a chip's data or address lines leave it on real boards: pins of one side
   * run out side by side in a bundle that then spreads, line by line, to the parts and vias
   * around it. The middle pin's line goes first, as the bundle's spine, to a pad 10 to 25 mm
   * ahead or else down a via; the others follow outwards from it on either side, each drawn
   * hard to run beside the line inside it, and each leaving the bundle a little before that line
   * does: to a free pad beside the bundle there, else to a via set off from it. A bus with fewer
   * than three lines is taken up again.
   */
  const spreadBuses = () => {
    const { W } = grid;
    /** The board a bus's source gets out to, stamped. */
    const area = new Int32Array(grid.owner.length);
    let areaMark = 0;

    /** Lay one spreading bus out of the side of part `pi` facing (ux, uy), if there's one to lay. */
    const spreadFrom = (pi: number, ux: number, uy: number): boolean => {
      const part = parts[pi];
      // Board mm in the side's frame: `a` along the way out from the part's centre, `q` across it.
      const vx = -uy, vy = ux;
      const A = (k: number) => (pads[k].x - part.x) * ux + (pads[k].y - part.y) * uy;
      const Q = (k: number) => (pads[k].x - part.x) * vx + (pads[k].y - part.y) * vy;
      // Free signal pins of the side, in order across it, each in a cell of its own.
      const pins: number[] = [];
      const side = part.pads.filter((k) => free(k) && pads[k].role === 'sig' && pads[k].out && pads[k].out![0] * ux + pads[k].out![1] * uy > 0.9).sort((u, v) => Q(u) - Q(v));
      for (const k of side) if (!pins.length || Q(k) - Q(pins[pins.length - 1]) >= p - 1e-6) pins.push(k);
      if (pins.length < 3) return false;
      const want = Math.min(pins.length, Math.round((4 + hash(pi, ux, uy, set.seed, 6911) * 6) * Math.min(1.5, amountAt(part.x, part.y))));
      if (want < 3) return false;
      const edgeA = Math.max(...pins.map(A)), q0 = Q(pins[0]), q1 = Q(pins[pins.length - 1]);
      // The board the side's middle pin gets out to: the lines' ends must lie in it, not walled off by copper laid before.
      areaMark++;
      for (const c of reach(pins[pins.length >> 1], Infinity)) area[c] = areaMark;
      const joins = (k: number) => {
        const got = reach(k, 40);
        return got.length >= 40 && got.some((c) => area[c] === areaMark);
      };

      // Pads a line may end at: free signal pads in front of the side, none facing away, none further
      // aside than ahead, whose way out joins the board the side gets out to; on another chip only
      // if the two talk.
      const cands: number[] = [];
      pads.forEach((pad, k) => {
        if (pad.part === pi || pad.role !== 'sig' || (pad.out && pad.out[0] * ux + pad.out[1] * uy > 0.3) || (isChip(parts[pad.part]) && (!pad.out || !kin(pi, pad.part)))) return;
        const da = A(k) - edgeA, q = Q(k);
        if (da < 4 || da > 40 || (da >= passiveReach && stripPorts.has(k))) return;
        const dq = q < q0 ? q0 - q : q > q1 ? q - q1 : 0;
        if (dq > da * 1.2 + 1 || !joins(k)) return;
        cands.push(k);
      });
      const ip = pins.length >> 1;

      // A bus is laid whole or not at all: what it changes is noted, to be put back if too few lines get through.
      const saved = { owner: grid.owner.slice(), under: grid.under.slice(), parent: grid.parent.slice(), used: used.slice(), traces: traces.length, vias: vias.length, pinToPin: pinToPin.length, report: routingReport?.completed.length ?? 0 };
      // Lines run beside each other far more keenly than Bundling asks of ordinary traces.
      // Only the bus's own lines draw it, on a pull field of its own, added to the board's after.
      const bundle = grid.bundle, hug = grid.hug.slice();
      grid.bundle = 0.8;
      grid.hug.fill(0);
      let made = 0;
      /** A line from pin `a` to pad `b`. */
      const toPad = (a: number, b: number, effort = 1): boolean => {
        const held: number[] = [];
        unwall(a, held);
        unwall(b, held);
        const budget = effort * (6000 + (400 * Math.hypot(pads[a].x - pads[b].x, pads[a].y - pads[b].y)) / p);
        // The margins open again where the line didn't take them.
        const ok = connect(a, b, sig, budget, true, 2);
        rewall(held);
        return ok && !!++made;
      };
      /** A line from pin `a` down a via put near (x, y). */
      const toVia = (a: number, x: number, y: number): boolean => {
        const vNet = grid.net(), vc = via(x, y, vNet, 2);
        if (vc < 0) return false;
        const held: number[] = [];
        unwall(a, held);
        const end: [number, number] = [grid.x(vc % W), grid.y(Math.floor(vc / W))];
        const net = grid.root(pads[a].net), r = clearance(sig, p), nk = neck(r);
        const straight = Math.hypot(pads[a].x - end[0], pads[a].y - end[1]);
        let path = grid.search(outerCell(a), exitOf(a), net, vNet, end, r, reachOf(Math.hypot(pads[a].x - x, pads[a].y - y)), 6000 + (400 * Math.hypot(pads[a].x - x, pads[a].y - y)) / p, nk, 0, escapeOf(a), spreadOf(a));
        // A line that wanders round its chip to its via is no bus line.
        if (path && pathLength(path) > 2 * straight + 2) path = null;
        if (!path) {
          rewall(held);
          discardVia(vc);
          return false;
        }
        layNecked(path, net, sig, r, nk, 0, [pads[a].x, pads[a].y], end);
        rewall(held);
        grid.join(net, vNet);
        used[a] = 1;
        return !!++made;
      };

      // The spine: to a pad 10 to 25 mm ahead, the straightest ahead first, else down a via as far out.
      const aside = (k: number) => {
        const q = Q(k);
        return q < q0 ? q0 - q : q > q1 ? q - q1 : 0;
      };
      const ahead = cands.filter((k) => A(k) - edgeA >= 10 && A(k) - edgeA <= 25).sort((u, v) => aside(u) / (A(u) - edgeA) - aside(v) / (A(v) - edgeA) || u - v);
      let spun = false;
      for (const k of ahead.slice(0, 3)) if ((spun = toPad(pins[ip], k, 2))) break;
      if (!spun) {
        const L = 12 + 13 * hash(pi, ux, uy, set.seed, 6913);
        const px = pads[pins[ip]].x, py = pads[pins[ip]].y;
        for (const f of [1, 0.75, 0.5]) if ((spun = toVia(pins[ip], px + ux * L * f, py + uy * L * f))) break;
      }
      if (spun) {
        // The spine as laid: a polyline, and where along it and to which side a point lies.
        const way: number[] = [];
        for (let t = saved.traces; t < traces.length; t++) way.push(...traces[t].pts);
        const total = lengthOf(way);
        // A spine that wanders is no bundle's way: the bus is left out.
        if (total > 1.6 * Math.hypot(way[way.length - 2] - way[0], way[way.length - 1] - way[1]) + 2) made = 0;
        const along = (t: number): [number, number, number, number] => {
          let run = 0;
          for (let i = 2; i < way.length; i += 2) {
            const dx = way[i] - way[i - 2], dy = way[i + 1] - way[i - 1], l = Math.hypot(dx, dy);
            if (l < 1e-9) continue;
            if (run + l >= t || i === way.length - 2) {
              const f = Math.min(1, (t - run) / l);
              return [way[i - 2] + dx * f, way[i - 1] + dy * f, -dy / l, dx / l];
            }
            run += l;
          }
          return [way[0], way[1], 0, 0];
        };
        const beside = (k: number) => {
          const px = pads[k].x, py = pads[k].y;
          let best = Infinity, side = 0, at = 0, run = 0;
          for (let i = 2; i < way.length; i += 2) {
            const ax = way[i - 2], ay = way[i - 1], dx = way[i] - ax, dy = way[i + 1] - ay, l2 = dx * dx + dy * dy;
            if (l2 < 1e-9) continue;
            const f = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
            const d = Math.hypot(px - ax - f * dx, py - ay - f * dy);
            if (d < best) [best, side, at] = [d, Math.sign(dx * (py - ay) - dy * (px - ax)), run + f * Math.sqrt(l2)];
            run += Math.sqrt(l2);
          }
          return { k, d: best, side, at };
        };
        const near = cands.map(beside).filter((c) => c.d < 7 && c.d > 0.8);
        // Then the rest, outwards from the spine on either side in turn, each leaving the bundle a
        // little before the line inside it: at a free pad beside the bundle there, else at a via
        // set off at 45°. Pins run right to left across the side, as `v` points left of the way out.
        const gap = Math.max(1.5, total * 0.1);
        for (const s of made ? [1, -1] : []) {
          let leave = total - gap * 0.5;
          for (let i = 1, pin = ip + s; pin >= 0 && pin < pins.length && made < want && leave > total * 0.3; i++, pin += s) {
            const off = i * 2 * p;
            const pad = near.filter((c) => c.side === s && !used[c.k] && c.at <= leave + 1 && c.at >= leave - gap * 1.5).sort((u, v) => v.at - u.at || u.k - v.k)[0];
            let ok = !!pad && toPad(pins[pin], pad.k);
            if (ok) leave = Math.min(leave, pad!.at) - gap;
            else {
              const [x, y, nx, ny] = along(leave);
              for (let e = 0; e < 3 && !ok; e++) {
                const out = off + 1.2 + 0.6 * (i % 2) + 0.8 * e;
                ok = toVia(pins[pin], x + nx * s * out, y + ny * s * out);
              }
              leave -= gap;
            }
            if (!ok) break;
          }
        }
      }
      grid.bundle = bundle;
      if (made < 3) {
        grid.owner.set(saved.owner);
        grid.under.set(saved.under);
        grid.parent.length = 0;
        grid.parent.push(...saved.parent);
        used.set(saved.used);
        for (let t = saved.traces; t < traces.length; t++) laid.delete(t);
        traces.length = saved.traces;
        vias.length = saved.vias;
        pinToPin.length = saved.pinToPin;
        if (routingReport) routingReport.completed.length = saved.report;
        grid.hug.set(hug);
        return false;
      }
      for (let c = 0; c < hug.length; c++) grid.hug[c] = bundle ? Math.max(hug[c], grid.hug[c]) : 0;
      // The lines of a bus keep their lengths: no meanders laid into them later.
      for (let t = saved.traces; t < traces.length; t++) tuned.add(t);
      return true;
    };

    // Spreading buses where they lie, as masks may set them.
    const busesAt = (x: number, y: number) => (masks?.varies('buses') ? masks.at('buses', x, y) : set.buses);
    if ((masks?.varies('buses') ? masks.peak('buses') : set.buses) <= 0) return;
    const order = parts.map((_, i) => i).filter((i) => isChip(parts[i])).sort((u, v) => hash(u, set.seed, 6901) - hash(v, set.seed, 6901) || u - v);
    for (const pi of order) {
      const part = parts[pi];
      if (hash(pi, set.seed, 6907) >= busesAt(part.x, part.y)) continue;
      // The sides facing the parts it talks to first, the rest in an order of its own.
      const turn = Math.floor(hash(pi, set.seed, 6909) * 4);
      const facing = [0, 1, 2, 3].map((t) => {
        const d = ((turn + t) % 4) * 2;
        let n = 0;
        for (const j of nodes) if (j !== pi && kin(pi, j) && ((parts[j].x - part.x) * DX[d] + (parts[j].y - part.y) * DY[d]) > 0.7 * partDist(pi, j)) n++;
        return { d, n, t };
      });
      facing.sort((u, v) => v.n - u.n || u.t - v.t);
      for (const { d } of facing) if (spreadFrom(pi, DX[d], DY[d])) break;
    }
  };

  // Spreading buses: a side of a chip gathered into a bundle that peels off to the parts in front of
  // it. First, while chips' sides are still open: decoupling and everything after crowd round them.
  spreadBuses();

  // Decoupling: each capacitor's supply end to the nearest supply pin of a chip, its other end to a via.
  parts.forEach((part, pi) => {
    const cap = (part.kind === 'chip' && part.size[3] === CAP) || part.kind === 'disc' || part.kind === 'film' || part.kind === 'can' || part.kind === 'radial' || part.kind === 'tantalum';
    if (motif[pi] || bound[part.pads[0]] || bound[part.pads[1]] || !cap || part.pads.length < 2 || !keep(6101, pi, 0.95, part.x, part.y)) return;
    const [pp, gp] = part.pads;
    let best = -1, bd = 9;
    parts.forEach((q) => {
      if (!isChip(q) || (through && q === part)) return;
      for (const k of q.pads) {
        if (bound[k] || pads[k].role !== 'pwr') continue;
        const d = Math.hypot(pads[k].x - pads[pp].x, pads[k].y - pads[pp].y);
        if (d < bd) [best, bd] = [k, d];
      }
    });
    const wide = part.kind === 'chip' ? sig : through && drilled(part) ? branch : pwr;
    if (!through || !used[pp]) {
      if (best < 0 || !connect(pp, best, wide, Infinity, false, 2.5)) fanout(pp, wide);
    }
    if (!through || !used[gp]) fanout(gp, wide);
  });

  // Other facing buses have the remaining pins after decoupling and chip-side fan-outs.
  pairs.sort((u, v) => u.rank - v.rank);
  for (const { a, b, d, rank } of pairs) {
    if (rank === Infinity || !room(a) || !room(b)) continue;
    const A = parts[a], Bp = parts[b];
    const want = Math.round((2 + rnd() * 8) * amountAt((A.x + Bp.x) / 2, (A.y + Bp.y) / 2));
    facingBus(a, b, d, want);
  }

  // Supply rails: the supply pins of neighbouring chips and their capacitors joined in trees, as a
  // rail runs along a row of chips with a short branch to each. Branches may end on the rail's
  // copper anywhere, so they meet it in T-junctions. Salt 6141.
  const railPads: number[] = [];
  {
    // Taps: chips' supply pins and capacitors' supply ends, one for each net, a capacitor's first:
    // the rail feeds the capacitor by a chip, whose own trace runs on to the pin, as on real boards.
    const capOf = (part: Part) => (part.kind === 'chip' && part.size[3] === CAP) || part.kind === 'tantalum' || part.kind === 'can';
    const seen = new Set<number>(), taps: number[] = [];
    const supply = pads.map((_, k) => k).filter((k) => pads[k].role === 'pwr' && !bound[k] && !noTap[k] && padCells[k].length && grid.owner[padCells[k][0]] > 0 && (isChip(parts[pads[k].part]) || capOf(parts[pads[k].part])));
    for (const k of [...supply.filter((k) => !isChip(parts[pads[k].part])), ...supply.filter((k) => isChip(parts[pads[k].part]))]) {
      const root = grid.root(pads[k].net);
      if (seen.has(root)) continue;
      seen.add(root);
      taps.push(k);
    }
    // Each tap's four nearest taps on other parts within 14 mm, shortest links first, laid only
    // between taps not yet joined: the rails come out as trees, never rings, and a tap walled in
    // stalls nothing. Routing sets the share of links tried.
    const dist = (u: number, v: number) => Math.hypot(pads[u].x - pads[v].x, pads[u].y - pads[v].y);
    const links = new Map<number, [number, number, number]>();
    for (const u of taps) {
      const near = taps.filter((v) => pads[v].part !== pads[u].part && dist(u, v) < 14).sort((v, w) => dist(u, v) - dist(u, w) || v - w);
      for (const v of near.slice(0, 4)) links.set(Math.min(u, v) * pads.length + Math.max(u, v), [dist(u, v), Math.min(u, v), Math.max(u, v)]);
    }
    const joined = new Set<number>();
    for (const [, u, v] of [...links.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])) {
      if (grid.root(pads[u].net) === grid.root(pads[v].net) || hash(u, v, set.seed, 6141) >= 0.8 * amountAt(pads[u].x, pads[u].y)) continue;
      if (connect(u, v, branch, 8000, false, 2) || connect(v, u, branch, 8000, false, 2)) joined.add(u).add(v);
    }
    railPads.push(...joined);
  }

  // Resistors and other passives: one end to a nearby chip pin, the other to a supply rail or a via.
  parts.forEach((part, pi) => {
    if (motif[pi] || isChip(part) || part.pads.length < 2 || part.kind === 'tp' || !keep(6203, pi, 0.8, part.x, part.y)) return;
    const [a, b] = part.pads;
    if (!used[a]) {
      let best = -1, bd = passiveReach;
      for (const q of parts) {
        if (!isChip(q)) continue;
        for (const k of q.pads) {
          if (used[k] || pads[k].role !== 'sig') continue;
          const d = Math.hypot(pads[k].x - pads[a].x, pads[k].y - pads[a].y);
          if (d < bd) [best, bd] = [k, d];
        }
      }
      if (best < 0 || !connect(a, best, sig, Infinity, false, 2.5)) fanout(a);
    }
    if (used[b]) return;
    // Some tie their other end into a supply rail close by, as pull-ups do, and become a tap the
    // next part of a row can join: a row of them shares one rail. Salt 6143.
    if (railPads.length && keep(6143, pi, 0.35, part.x, part.y)) {
      const near = railPads.map((q) => ({ q, d: Math.hypot(pads[q].x - pads[b].x, pads[q].y - pads[b].y) })).filter(({ d }) => d < 6).sort((u, v) => u.d - v.d || u.q - v.q);
      for (const { q } of near.slice(0, 2))
        if (connect(b, q, sig, 4000, false, 2)) {
          railPads.push(b);
          return;
        }
    }
    fanout(b);
  });

  // Pins left over fan out to vias, more on busier boards; supply and ground pins always do.
  pads.forEach((pad, k) => {
    if (used[k] || !isChip(parts[pad.part])) return;
    const always = pad.role === 'gnd' || pad.role === 'pwr';
    if (always ? keep(6301, k, 0.9, pad.x, pad.y) : keep(6307, k, 0.45, pad.x, pad.y)) fanout(k, always && parts[pad.part].kind !== 'gull' && parts[pad.part].kind !== 'qfn' ? pwr : sig);
  });

  /** Start noting what is laid, to keep it or take it all back. */
  const hold = () => {
    const t0 = traces.length, v0 = vias.length, log: number[] = [];
    grid.log = log;
    return (keep: boolean) => {
      grid.log = null;
      if (keep) return;
      grid.undo(log);
      for (let t = t0; t < traces.length; t++) laid.delete(t);
      traces.length = t0;
      vias.length = v0;
    };
  };
  // Long buses down the routing blocks, between rows of vias at either end, along the image's lines.
  buses(grid, plan, set, flow, via, lay, discardVia, sig, match, hold, masks);

  // Length tuning: some long signal traces meander to a longer length, as clock and data lines
  // are matched to a reference, where there is room beside them once everything else is laid.
  if (set.meanders > 0)
    for (const t of pinToPin) {
      const l = lengthOf(traces[t].pts);
      if (tuned.has(t) || l < 4 || hash(t, set.seed, 6427) >= set.meanders * 0.6) continue;
      meander(t, Math.min(8, l * (0.15 + 0.35 * hash(t, set.seed, 6429))));
    }

  // Stitching vias through the ground pour.
  const stitch = Math.max(2.54, 5 / Math.sqrt(Math.max(0.2, amount)));
  const gnd = grid.net();
  for (let y = -hh + stitch; y < hh - stitch / 2; y += stitch)
    for (let x = -hw + stitch; x < hw - stitch / 2; x += stitch) {
      const c = cellAt(plan, x, y);
      if (c < 0 || plan.zone[c] !== POUR) continue;
      const g = cellOf(x, y);
      if (g >= 0 && grid.open(g, 2, gnd)) via(x, y, gnd, 0);
    }
  traces.forEach((t, i) => {
    if (i < planned && set.traceCorners !== 'curved') return;
    const pts = corners(t.pts, set.traceCorners, p);
    if (!t.corridor || clearLine(pts)) t.pts = pts;
  });
  // Nets joined along the way (rails, links into laid copper) end as one.
  for (const pad of pads) pad.net = grid.root(pad.net);
  for (const trace of traces) trace.net = grid.root(trace.net);
  for (const v of vias) v.net = grid.root(v.net);
  return { traces, vias, routingReport };
}

/** Buses of parallel traces down each routing block, from a row of vias to another. */
function buses(grid: Grid, plan: Plan, set: Settings, flow: Flow | undefined, via: (x: number, y: number, net: number, reach?: number) => number, lay: (path: number[], net: number, width: number, r: number) => number, discardVia: (c: number) => void, width: number, match: (lines: number[], swing: number) => void, hold: () => (keep: boolean) => void, masks?: MaskField): void {
  const r = clearance(width, grid.p);
  const { W, H } = plan;
  const seen = new Uint8Array(W * H);
  for (let k0 = 0; k0 < W * H; k0++) {
    if (seen[k0] || plan.zone[k0] !== TRACES) continue;
    const cells = [k0];
    seen[k0] = 1;
    for (let h = 0; h < cells.length; h++) {
      const c = cells[h], i = c % W, j = (c - i) / W;
      for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
        const q = jj * W + ii;
        if (!seen[q] && plan.zone[q] === TRACES) {
          seen[q] = 1;
          cells.push(q);
        }
      }
    }
    if (cells.length < 4) continue;
    // Which way the block runs: along the image's lines where they're clear, else its longer side.
    let sx = 0, sy = 0, fx = 0, fy = 0, fill = 0;
    const xs: number[] = [], ys: number[] = [];
    for (const c of cells) {
      const x = plan.x0 + ((c % W) + 0.5) * plan.cell, y = plan.y0 + (Math.floor(c / W) + 0.5) * plan.cell;
      xs.push(x);
      ys.push(y);
      sx += x;
      sy += y;
      fill += plan.fill[c];
      if (flow) {
        // Directions are axes: double the angle to average them.
        const a = Math.atan2(flow.dy[c], flow.dx[c]) * 2;
        fx += Math.cos(a) * flow.strength[c];
        fy += Math.sin(a) * flow.strength[c];
      }
    }
    const m = cells.length;
    sx /= m;
    sy /= m;
    fill /= m;
    let cxx = 0, cyy = 0, cxy = 0;
    for (let k = 0; k < m; k++) {
      cxx += (xs[k] - sx) ** 2;
      cyy += (ys[k] - sy) ** 2;
      cxy += (xs[k] - sx) * (ys[k] - sy);
    }
    let angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    // Routing and Contours where the block lies, as masks may set them.
    const contours = masks ? masks.at('contours', sx, sy) : set.contours;
    const routing = masks ? masks.at('routing', sx, sy) : set.routing;
    if (routing <= 0) continue;
    if (flow && Math.hypot(fx, fy) / m > 0.15 * (1.2 - contours)) angle = Math.atan2(fy, fx) / 2;
    // Buses run along the grid's eight directions.
    angle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const vx = -uy, vy = ux;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < m; k++) {
      const a = (xs[k] - sx) * ux + (ys[k] - sy) * uy, b = (xs[k] - sx) * vx + (ys[k] - sy) * vy;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    // Buses side by side across the block, each of a few to a dozen lines, and broken along it
    // into runs between rows of vias: the darker the block, the more lines and the closer.
    // Length tuning spreads some blocks' buses to give each line room to meander.
    const tune = hash(k0, set.seed, 6431) < set.meanders;
    const pitch = grid.p * (ux && uy ? 1.414 : 1) * (tune ? 3 : fill > 0.55 ? 1 : 2) * (2 * r + 1);
    const lines = Math.max(3, Math.min(14, Math.round((3 + 9 * fill) * Math.min(1.4, routing))));
    const gap = 4.5 - 3 * fill;
    const span = lines * pitch + gap;
    const count = Math.max(1, Math.floor((b1 - b0 + plan.cell * 0.6) / span));
    const offset = (b1 - b0 - (count - 1) * span) / 2;
    for (let n = 0; n < count; n++) {
      const bc = b0 + offset + n * span;
      let a = a0 - plan.cell * 0.3 + hash(n, k0, set.seed, 6411) * 4;
      while (a < a1 - 6) {
        const len = 14 + hash(n, Math.round(a), set.seed, 6413) * 30;
        const end = Math.min(a + len, a1 + plan.cell * 0.3);
        const run: number[] = [];
        // Each line's ends: vias staggered in three rows at each end, as at the ends of real buses.
        const ends: [number, number][][] = [];
        const inBlock = (q: [number, number]) => {
          const c = cellAt(plan, q[0], q[1]);
          return c >= 0 && plan.zone[c] === TRACES;
        };
        for (let l = 0; l < lines; l++) {
          const b = bc + (l - (lines - 1) / 2) * pitch;
          const st = (l % 3) * grid.p * 3;
          const pa: [number, number] = [sx + ux * (a + st) + vx * b, sy + uy * (a + st) + vy * b];
          const pb: [number, number] = [sx + ux * (end - st) + vx * b, sy + uy * (end - st) + vy * b];
          if (inBlock(pa) && inBlock(pb)) ends.push([pa, pb]);
        }
        // A run of fewer than three lines reads as stray copper, not a bus: it is left out, or taken up again.
        const settle = ends.length >= 3 ? hold() : null;
        for (const [pa, pb] of settle ? ends : []) {
          const net = grid.net();
          const ca = via(pa[0], pa[1], net, 1);
          if (ca < 0) continue;
          const goal = grid.net();
          const cb = via(pb[0], pb[1], goal, 1);
          if (cb < 0) {
            discardVia(ca);
            continue;
          }
          const gx = grid.x(cb % grid.W), gy = grid.y(Math.floor(cb / grid.W));
          const path = grid.search(ca, -1, net, goal, [gx, gy], r, Math.ceil(4 / grid.p));
          if (!path) {
            discardVia(cb);
            discardVia(ca);
            continue;
          }
          const t = lay(path, net, width, r);
          if (t >= 0) run.push(t);
          grid.join(net, goal);
        }
        settle?.(run.length >= 3);
        // The staggered vias leave the lines of a run different lengths: tuning matches them.
        if (tune && run.length >= 3) match(run, 1);
        a = end + 2 + hash(n, Math.round(end), set.seed, 6417) * 3;
      }
    }
  }
}

/** The way out of `part`'s pins that faces (x, y) best, if any faces it by more than 0.3. */
export function faceToward(part: Part, pads: Pad[], x: number, y: number): [number, number] | undefined {
  const d = Math.hypot(x - part.x, y - part.y) || 1, ux = (x - part.x) / d, uy = (y - part.y) / d;
  let face: [number, number] | undefined, most = 0.3;
  for (const k of part.pads) {
    const o = pads[k].out, f = o ? o[0] * ux + o[1] * uy : 0;
    if (o && f > most + 1e-6) [face, most] = [o, f];
  }
  return face;
}

/**
 * Whether `part` has a pin row facing `to` with a signal pin in it, whatever is taken: null if so,
 * else why not.
 */
export function facingSignal(part: Part, pads: Pad[], to: Part): Exclude<PinShortage, 'pinsTaken'> | null {
  const face = facesPart(part, pads, to);
  if (!face) return 'noFacingRow';
  return part.pads.some(k => pads[k].role === 'sig' && pads[k].out?.[0] === face[0] && pads[k].out?.[1] === face[1]) ? null : 'noSignalPin';
}

/** The pin row of `part` that faces `to` squarely enough to start a bus to it (by more than 0.6), if any. */
export function facesPart(part: Part, pads: Pad[], to: Part): [number, number] | undefined {
  const face = faceToward(part, pads, to.x, to.y);
  const d = Math.hypot(to.x - part.x, to.y - part.y) || 1;
  return face && (face[0] * (to.x - part.x) + face[1] * (to.y - part.y)) / d > 0.6 ? face : undefined;
}
