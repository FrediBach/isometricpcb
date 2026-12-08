/**
 * Routing: the traces and vias of the top layer, laid on a fine grid by an octilinear search,
 * the way boards are routed. Traces turn by 45° and never doubles back; they keep clear of
 * other nets, of part bodies and of the board's edge, and never cross. What gets wired follows
 * real boards: each decoupling capacitor to its chip's supply pin and a via to ground, buses
 * between facing sides of chips and connectors, pins fanned out to vias, and long buses down
 * the routing blocks, following the image's lines as Contours asks. See docs/board-rules.md.
 */
import type { MaskField } from './image-masks';
import { POUR, TRACES, BARE, cellAt, type Pad, type Part, type Plan, type Trace, type Via } from './board';
import { topPaths, type Assembly } from './recipes';
import { CAP } from './footprints';
import { hash, sequence } from './rng';
import type { Settings } from './settings';

/** Direction steps of the octilinear grid, counter-clockwise from +x. */
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
/** Extra cost of a turn by k eighths; three or more eighths is not allowed. */
const TURN = [0, 0.35, 1.6];

export const SIGNAL = 0.2;
export const POWER_TRACE = 0.5;
/** A supply branch that can leave a drilled pad on the signal routing grid, in board mm. */
const SUPPLY_BRANCH = 0.35;
const THROUGH_HOLE = new Set(['axial', 'disc', 'film', 'photoresistor', 'seven-segment', 'opto-slot', 'sounder', 'encoder', 'loop-tp', 'radial', 'dip', 'header', 'to92', 'to220', 'sip', 'dip-switch', 'toroid', 'trimmer']);
const PASSIVE_PARTS = new Set(['chip', 'axial', 'disc', 'film', 'photoresistor', 'tantalum', 'tp', 'loop-tp']);
const VIA: [number, number] = [0.6, 0.3];

/** Where image lines run across the board: a unit direction and how clearly, per plan cell. */
export type Flow = { dx: Float32Array; dy: Float32Array; strength: Float32Array };

export type RoutingReport = { completed: [number,number][]; unresolved: [number,number][] };
export type Routed = { traces: Trace[]; vias: Via[]; routingReport?: RoutingReport };

/** The routing grid: which net owns each cell, or -1 where nothing may go. */
class Grid {
  readonly W: number;
  readonly H: number;
  readonly owner: Int32Array;
  readonly cost: Float32Array;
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
  /** Whether a cell and the cells within `r` of it are free or already this net's. */
  open(c: number, r: number, net: number): boolean {
    const i = c % this.W, j = (c - i) / this.W;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) return false;
        const o = this.owner[jj * this.W + ii];
        if (o !== 0 && (o < 0 || this.root(o) !== net)) return false;
      }
    return true;
  }
  mark(c: number, r: number, net: number): void {
    const i = c % this.W, j = (c - i) / this.W;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) continue;
        const k = jj * this.W + ii;
        if (this.owner[k] >= 0) this.owner[k] = net;
      }
  }
  block(x0: number, y0: number, x1: number, y1: number, value = -1): void {
    const i0 = Math.max(0, this.i(x0)), i1 = Math.min(this.W - 1, this.i(x1)), j0 = Math.max(0, this.j(y0)), j1 = Math.min(this.H - 1, this.j(y1));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.owner[j * this.W + i] = value;
  }

  /**
   * An octilinear path from a cell to any cell of net `to`, for net `net` at clearance
   * `r`, leaving the first cell in direction `dir0` if it is given; null if there's none in reach.
   */
  search(start: number, dir0: number, net: number, to: number, goal: [number, number], r: number, reach: number, budget = Infinity): number[] | null {
    const { W, H } = this;
    this.gen++;
    const gen = this.gen;
    const si = start % W, sj = (start - si) / W;
    const [gx, gy] = [this.i(goal[0]), this.j(goal[1])];
    const lo = [Math.max(0, Math.min(si, gx) - reach), Math.max(0, Math.min(sj, gy) - reach)];
    const hi = [Math.min(W - 1, Math.max(si, gx) + reach), Math.min(H - 1, Math.max(sj, gy) + reach)];
    const heap: number[] = [];
    const keys: number[] = [];
    const push = (s: number, f: number) => {
      heap.push(s);
      keys.push(f);
      let k = heap.length - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (keys[up] <= keys[k]) break;
        [heap[up], heap[k]] = [heap[k], heap[up]];
        [keys[up], keys[k]] = [keys[k], keys[up]];
        k = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const lastS = heap.pop()!, lastK = keys.pop()!;
      if (heap.length) {
        heap[0] = lastS;
        keys[0] = lastK;
        let k = 0;
        for (;;) {
          const a = 2 * k + 1, b = a + 1;
          let m = k;
          if (a < heap.length && keys[a] < keys[m]) m = a;
          if (b < heap.length && keys[b] < keys[m]) m = b;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          [keys[m], keys[k]] = [keys[k], keys[m]];
          k = m;
        }
      }
      return top;
    };
    // A distant connection spends its search budget along the direction of its destination.
    const heuristicWeight = Number.isFinite(budget) ? 1.4 : 0.75;
    const h = (i: number, j: number) => {
      const dx = Math.abs(i - gx), dy = Math.abs(j - gy);
      return (Math.max(dx, dy) + 0.414 * Math.min(dx, dy)) * heuristicWeight;
    };
    const dirs = dir0 >= 0 ? [dir0] : [0, 1, 2, 3, 4, 5, 6, 7];
    for (const d of dirs) {
      const s = start * 8 + d;
      this.stamp[s] = gen;
      this.g[s] = 0;
      this.from[s] = -1;
      push(s, h(si, sj));
    }
    let expanded = 0;
    const limit = Math.min(budget, (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * 6);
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
      for (let t = -2; t <= 2; t++) {
        const nd = (d + t + 8) & 7;
        const ni = i + DX[nd], nj = j + DY[nd];
        if (ni < lo[0] || nj < lo[1] || ni > hi[0] || nj > hi[1]) continue;
        const nc = nj * W + ni;
        const o = this.owner[nc];
        const arrive = o > 0 && this.root(o) === to;
        if (!arrive && !this.open(nc, r, net)) continue;
        if (DX[nd] && DY[nd]) {
          // Never squeeze diagonally past another net's corner.
          const a = this.owner[j * W + ni], b = this.owner[nj * W + i];
          const foreign = (o2: number) => o2 !== 0 && (o2 < 0 || (this.root(o2) !== net && this.root(o2) !== to));
          if (foreign(a) || foreign(b)) continue;
        }
        const step = (DX[nd] && DY[nd] ? 1.414 : 1) * this.cost[nc] + TURN[Math.abs(t)];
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

/** Direction index of a unit vector on the grid, or -1. */
function dirOf(v?: [number, number]): number {
  if (!v) return -1;
  const a = Math.round((Math.atan2(v[1], v[0]) / Math.PI) * 4);
  return (a + 8) & 7;
}

/** Wire up the placed parts and lay buses down the routing blocks. */
export function route(hw: number, hh: number, parts: Part[], pads: Pad[], holes: { x: number; y: number; ring: number }[], plan: Plan, set: Settings, flow?: Flow, assemblies: Assembly[] = [], keepClear?: (x: number, y: number) => boolean, masks?: MaskField): Routed {
  const p = Math.max(0.3, Math.round(Math.min(1, 1.5 / set.zoom) * 20) / 20);
  const grid = new Grid(hw, hh, p);
  const rnd = sequence(set.seed * 104729 + 3);
  const traces: Trace[] = [];
  const vias: Via[] = [];
  const amount = Math.min(4, set.routing);
  // Masks can set Routing for parts of the board: it decides what is wired there, and the buses.
  const local = masks?.varies('routing') ? masks : undefined;
  const amountAt = (x: number, y: number) => (local ? Math.min(4, local.at('routing', x, y)) : amount);
  if ((local ? local.peak('routing') : amount) <= 0) return { traces, vias };

  // Clear of the board's edge and its holes.
  const edge = 0.6;
  grid.block(-hw, -hh, hw, -hh + edge);
  grid.block(-hw, hh - edge, hw, hh);
  grid.block(-hw, -hh, -hw + edge, hh);
  grid.block(hw - edge, -hh, hw, hh);
  for (const h of holes) grid.block(h.x - h.ring - 0.5, h.y - h.ring - 0.5, h.x + h.ring + 0.5, h.y + h.ring + 0.5);
  // Part bodies, then each pad as a net of its own.
  for (const part of parts) grid.block(part.x - part.cx + 0.25, part.y - part.cy + 0.25, part.x + part.cx - 0.25, part.y + part.cy - 0.25);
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
  // Open the pad's outward edge through the clearance rim of its own courtyard.
  // The body stays blocked. Copper is committed only when the subsequent search succeeds.
  const drilled = (part: Part) => THROUGH_HOLE.has(part.kind);
  const through = set.era > 0 && set.routing > 1 && parts.some(drilled);
  if (through || keepClear || set.routing > 4)
    for (const pad of pads) {
      const part = parts[pad.part];
      const hole = through && drilled(part);
      if (!hole && !keepClear && set.routing <= 4) continue;
      let out = pad.out;
      if (!out && hole && (part.kind === 'header' || part.kind === 'sip')) {
        // Header rows escape across the short axis, including the pins in the middle.
        out = part.rot % 2 ? [pad.x < part.x ? -1 : 1, 0] : [0, pad.y < part.y ? -1 : 1];
      }
      if (!out && (hole || ['chip', 'crystal', 'diode', 'can', 'coin'].includes(part.kind))) {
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
      const k=j*grid.W+i;
      if(keepClear && !grid.owner[k] && keepClear(grid.x(i),grid.y(j))) grid.owner[k]=-1;
      grid.cost[k] = z === TRACES ? 0.75 : z === BARE ? 1.6 - 0.4 * (c < 0 ? 0 : plan.fill[c]) : z === POUR ? 1.3 : 1;
    }

  const used = new Uint8Array(pads.length);
  /** Lay a found path as a trace and give its cells to the net. */
  const lay = (path: number[], net: number, width: number, r: number, from?: [number, number], to?: [number, number]) => {
    for (const c of path) grid.mark(c, r, net);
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
    if (pts.length >= 4) traces.push({ pts, width, net });
  };

  const cellOf = (x: number, y: number) => {
    const i = grid.i(x), j = grid.j(y);
    return i < 0 || j < 0 || i >= grid.W || j >= grid.H ? -1 : j * grid.W + i;
  };
  const reachOf = (dist: number) => Math.ceil((3 + dist * 0.35) / p);

  const routingReport:RoutingReport | undefined = keepClear ? {completed:[],unresolved:[]} : undefined;
  /** Wire pad a to pad b. */
  const connect = (a: number, b: number, width = SIGNAL, budget = Infinity): boolean => {
    const A = pads[a], Bp = pads[b];
    const net = grid.root(A.net), to = grid.root(Bp.net);
    if (net === to) return true;
    const start = padCells[a][0];
    if (start === undefined) return false;
    const r = width >= 0.45 ? 1 : 0;
    const path = grid.search(start, dirOf(A.out), net, to, [Bp.x, Bp.y], r, reachOf(Math.hypot(A.x - Bp.x, A.y - Bp.y)), budget);
    if (!path) { routingReport?.unresolved.push([a,b]);return false; }
    routingReport?.completed.push([a,b]);
    lay(path, net, width, r, [A.x, A.y], [Bp.x, Bp.y]);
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
          if (!grid.open(c, 1, net)) continue;
          grid.mark(c, 1, net);
          vias.push({ x: grid.x(i), y: grid.y(j), d: VIA[0], drill: VIA[1], net });
          return c;
        }
    return -1;
  };

  /** Take pad a down a via a little way off, along its way out if it has one. */
  const fanout = (a: number, width = SIGNAL): boolean => {
    const A = pads[a];
    const [ox, oy] = A.out ?? (() => {
      const t = Math.floor(rnd() * 8);
      return [DX[t] / Math.hypot(DX[t], DY[t]), DY[t] / Math.hypot(DX[t], DY[t])];
    })();
    const d = Math.max(A.hx, A.hy) + 0.9 + rnd() * 1.2 + Math.max(0, amount - 2) * 2;
    // Dog-bone: out, then a short 45° step, as fan-outs are drawn.
    const side = rnd() < 0.5 ? -1 : 1;
    const x = A.x + ox * d - oy * side * d * 0.4, y = A.y + oy * d + ox * side * d * 0.4;
    const vNet = grid.net();
    const c = via(x, y, vNet, 2);
    if (c < 0) return false;
    if (!connect2(a, vNet, [grid.x(c % grid.W), grid.y(Math.floor(c / grid.W))], width)) {
      // Not reachable: take the via back.
      grid.mark(c, 1, 0);
      vias.pop();
      return false;
    }
    used[a] = 1;
    return true;
  };
  /** Wire pad a to whatever net `to` is, ending at `end`. */
  const connect2 = (a: number, to: number, end: [number, number], width: number): boolean => {
    const A = pads[a];
    const net = grid.root(A.net);
    const start = padCells[a][0];
    if (start === undefined) return false;
    const r = width >= 0.45 ? 1 : 0;
    const path = grid.search(start, dirOf(A.out), net, grid.root(to), end, r, reachOf(Math.hypot(A.x - end[0], A.y - end[1])));
    if (!path) return false;
    lay(path, net, width, r, [A.x, A.y], end);
    grid.join(net, to);
    return true;
  };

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
      }
      for (const pts of topPaths(c)) traces.push({ pts, width: c.width, net });
    }

  for (let i = 0; i < bound.length; i++) if (bound[i]) for (const c of padCells[i]) grid.owner[c] = -1;

  // Spend a bounded search on distant signal pins before local fan-outs close their exits.
  if (set.routing > 4) {
    const strength = (set.routing - 4) / 8;
    const span = 2 * Math.max(hw, hh);
    const ports: number[] = [];
    for (const part of parts) {
      const signals = part.pads.filter(k => !used[k] && pads[k].role === 'sig' && grid.owner[padCells[k][0]] === pads[k].net);
      if (signals.length) ports.push(signals[Math.floor(hash(signals[0], set.seed, 6741) * signals.length)]);
    }
    ports.sort((a, b) => hash(a, set.seed, 6743) - hash(b, set.seed, 6743));
    const sample = ports.slice(0, 180);
    const pairs = [];
    const target = span * (0.22 + 0.55 * strength);
    for (let i = 0; i < sample.length; i++)
      for (let j = i + 1; j < sample.length; j++) {
        const a = pads[sample[i]], b = pads[sample[j]];
        const dx = b.x - a.x, dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (distance < target * 0.55) continue;
        if (a.out && dx * a.out[0] + dy * a.out[1] < 0) continue;
        if (b.out && dx * b.out[0] + dy * b.out[1] > 0) continue;
        pairs.push({ a: sample[i], b: sample[j], error: Math.abs(distance - target) });
      }
    pairs.sort((a, b) => a.error - b.error);
    const tried = new Set<number>();
    let attempts = 0;
    for (const { a, b } of pairs) {
      if (tried.has(a) || tried.has(b)) continue;
      tried.add(a);
      tried.add(b);
      connect(a, b, SIGNAL, 12000);
      if (++attempts >= Math.ceil(48 * strength)) break;
    }
  }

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
        if (connect(k, q, a.role === 'sig' ? SIGNAL : SUPPLY_BRANCH, 1600)) break;
    }
  }

  // Decoupling: each capacitor's supply end to the nearest supply pin of a chip, its other end to a via.
  parts.forEach((part, pi) => {
    const cap = (part.kind === 'chip' && part.size[3] === CAP) || part.kind === 'disc' || part.kind === 'film' || part.kind === 'can' || part.kind === 'radial' || part.kind === 'tantalum';
    if (bound[part.pads[0]] || bound[part.pads[1]] || !cap || part.pads.length < 2 || !keep(6101, pi, 0.95, part.x, part.y)) return;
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
    const wide = part.kind === 'chip' ? SIGNAL : through && drilled(part) ? SUPPLY_BRANCH : POWER_TRACE;
    if (!through || !used[pp]) {
      if (best >= 0) connect(pp, best, wide);
      else fanout(pp, wide);
    }
    if (!through || !used[gp]) fanout(gp, wide);
  });

  // Buses between facing sides of chips and connectors, pins in order so they never cross.
  const chips = parts.map((part, i) => ({ part, i })).filter(({ part }) => isChip(part) && part.pads.some((k) => pads[k].out));
  const pairs: { a: number; b: number; d: number }[] = [];
  for (let x = 0; x < chips.length; x++)
    for (let y = x + 1; y < chips.length; y++) {
      const A = chips[x].part, Bp = chips[y].part;
      const d = Math.hypot(A.x - Bp.x, A.y - Bp.y);
      if (d < 45) pairs.push({ a: chips[x].i, b: chips[y].i, d });
    }
  pairs.sort((u, v) => u.d - v.d);
  const busy = new Map<number, number>();
  for (const { a, b, d } of pairs) {
    if ((busy.get(a) ?? 0) >= 3 || (busy.get(b) ?? 0) >= 3) continue;
    const A = parts[a], Bp = parts[b];
    const ux = (Bp.x - A.x) / d, uy = (Bp.y - A.y) / d;
    const facingPins = (part: Part, sx: number, sy: number) => part.pads.filter((k) => !used[k] && pads[k].role === 'sig' && pads[k].out && pads[k].out![0] * sx + pads[k].out![1] * sy > 0.6);
    const pa = facingPins(A, ux, uy), pb = facingPins(Bp, -ux, -uy);
    const n = Math.min(pa.length, pb.length, Math.round((2 + rnd() * 8) * amountAt((A.x + Bp.x) / 2, (A.y + Bp.y) / 2)));
    if (n < 1) continue;
    // Pins in order across the line between the parts, from the middle of each row.
    const across = (k: number) => -pads[k].x * uy + pads[k].y * ux;
    const pick = (list: number[]) => {
      const sorted = list.slice().sort((u, v) => across(u) - across(v));
      const start = Math.max(0, Math.floor((sorted.length - n) / 2));
      return sorted.slice(start, start + n);
    };
    const la = pick(pa), lb = pick(pb);
    let made = 0;
    for (let k = 0; k < n; k++) if (connect(la[k], lb[k])) made++;
    if (made) {
      busy.set(a, (busy.get(a) ?? 0) + 1);
      busy.set(b, (busy.get(b) ?? 0) + 1);
    }
  }

  // Resistors and other passives: one end to a nearby chip pin, the other to the next part or a via.
  parts.forEach((part, pi) => {
    if (isChip(part) || part.pads.length < 2 || part.kind === 'tp' || !keep(6203, pi, 0.8, part.x, part.y)) return;
    const [a, b] = part.pads;
    if (!used[a]) {
      let best = -1, bd = 7;
      for (const q of parts) {
        if (!isChip(q)) continue;
        for (const k of q.pads) {
          if (used[k] || pads[k].role !== 'sig') continue;
          const d = Math.hypot(pads[k].x - pads[a].x, pads[k].y - pads[a].y);
          if (d < bd) [best, bd] = [k, d];
        }
      }
      if (best < 0 || !connect(a, best)) fanout(a);
    }
    if (!used[b]) fanout(b);
  });

  // Pins left over fan out to vias, more on busier boards; supply and ground pins always do.
  pads.forEach((pad, k) => {
    if (used[k] || !isChip(parts[pad.part])) return;
    const always = pad.role === 'gnd' || pad.role === 'pwr';
    if (always ? keep(6301, k, 0.9, pad.x, pad.y) : keep(6307, k, 0.45, pad.x, pad.y)) fanout(k, always && parts[pad.part].kind !== 'gull' && parts[pad.part].kind !== 'qfn' ? POWER_TRACE : SIGNAL);
  });

  // Long buses down the routing blocks, between rows of vias at either end, along the image's lines.
  buses(grid, plan, set, flow, via, lay, vias, masks);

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
  if (through || assemblies.length || set.routing > 4) {
    for (const pad of pads) pad.net = grid.root(pad.net);
    for (const trace of traces) trace.net = grid.root(trace.net);
    for (const v of vias) v.net = grid.root(v.net);
  }
  return { traces, vias, routingReport };
}

/** Buses of parallel traces down each routing block, from a row of vias to another. */
function buses(grid: Grid, plan: Plan, set: Settings, flow: Flow | undefined, via: (x: number, y: number, net: number, reach?: number) => number, lay: (path: number[], net: number, width: number, r: number) => void, vias: Via[], masks?: MaskField): void {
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
    const pitch = grid.p * (ux && uy ? 1.414 : 1) * (fill > 0.55 ? 1 : 2);
    const lines = Math.max(2, Math.min(14, Math.round((3 + 9 * fill) * Math.min(1.4, routing))));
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
        for (let l = 0; l < lines; l++) {
          const b = bc + (l - (lines - 1) / 2) * pitch;
          // Vias staggered in three rows at each end, as at the ends of real buses.
          const st = (l % 3) * grid.p * 3;
          const pa: [number, number] = [sx + ux * (a + st) + vx * b, sy + uy * (a + st) + vy * b];
          const pb: [number, number] = [sx + ux * (end - st) + vx * b, sy + uy * (end - st) + vy * b];
          const inBlock = (q: [number, number]) => {
            const c = cellAt(plan, q[0], q[1]);
            return c >= 0 && plan.zone[c] === TRACES;
          };
          if (!inBlock(pa) || !inBlock(pb)) continue;
          const net = grid.net();
          const ca = via(pa[0], pa[1], net, 1);
          if (ca < 0) continue;
          const goal = grid.net();
          const cb = via(pb[0], pb[1], goal, 1);
          if (cb < 0) {
            grid.mark(ca, 1, 0);
            vias.pop();
            continue;
          }
          const gx = grid.x(cb % grid.W), gy = grid.y(Math.floor(cb / grid.W));
          const path = grid.search(ca, -1, net, goal, [gx, gy], 0, Math.ceil(4 / grid.p));
          if (!path) {
            for (const c of [ca, cb]) grid.mark(c, 1, 0);
            vias.splice(vias.length - 2, 2);
            continue;
          }
          lay(path, net, SIGNAL, 0);
          grid.join(net, goal);
        }
        a = end + 2 + hash(n, Math.round(end), set.seed, 6417) * 3;
      }
    }
  }
}
