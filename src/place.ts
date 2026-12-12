/**
 * Placement: the parts each zone of the plan holds, put where real boards put them. Mounting
 * holes in the corners and fiducials beside them; connectors on the edges, opening outwards;
 * a processor in the middle of its block with decoupling capacitors round it and its crystal
 * close by; regulators with their inductors and capacitors; small chips in rows, each with its
 * capacitor; resistors and capacitors in arrays. Parts sit on the 1.27 mm grid, turned by quarter
 * turns, and their courtyards never overlap. How full each block is follows the image's tone.
 * See docs/board-rules.md.
 */
import { CORE, LOGIC, PASSIVES, POUR, POWER, TRACES, axes, cellAt, type Board, type Pad, type Part, type Plan } from './board';
import { AXIALS, CHIPS, GULLS, footprint, BEAD, CAP, LED, RES, type ChipSize, type Foot, type Gull } from './footprints';
import { hash, sequence } from './rng';
import type { EdgeSide, Settings } from './settings';

import { partMix } from './part-mix';
import { EXOTIC_TYPE_IDS, partTypes, type ExoticTypeId } from './part-types';
import { PARTS, partRules, type PartSpec, type Refusal } from './part-rules';
import { assemble, strokeAt, type BankReport } from './circuits';
import { bindRecipe, indicatorRow, opampChannel, socketInput, usbInput, type Assembly, type Recipe, type Wire } from './recipes';
import type { Camera } from './camera';
import { TARGET_CELL, toneAt, type Target } from './image-read';
import { wantedTone } from './tune';
import type { Flow } from './route';
import type { MaskField } from './image-masks';
import { EXOTIC_PINS, PIN_KINDS, type PinKindId, type PinOutcomes, type PlacedPin } from './image-pins';
import type { ArtKeep } from './art';
import { barredUnder, LINK_PART_KINDS, notchFor, POST_KEEP, SINK_APART, type PlaceStack } from './stack';

const GRID = 1.27;
/** Occupancy cells, mm. */
const RES_MM = 0.25;
/** Clearance from the board's edge for anything but connectors, mm. */
const EDGE = 0.8;

/** Which parts of the board are taken, at a quarter millimetre. */
class Occupancy {
  readonly W: number;
  readonly H: number;
  readonly taken: Uint8Array;
  constructor(readonly hw: number, readonly hh: number) {
    this.W = Math.ceil((hw * 2) / RES_MM);
    this.H = Math.ceil((hh * 2) / RES_MM);
    this.taken = new Uint8Array(this.W * this.H);
  }
  private span(x0: number, y0: number, x1: number, y1: number): [number, number, number, number] {
    return [Math.max(0, Math.floor((x0 + this.hw) / RES_MM)), Math.max(0, Math.floor((y0 + this.hh) / RES_MM)), Math.min(this.W - 1, Math.ceil((x1 + this.hw) / RES_MM) - 1), Math.min(this.H - 1, Math.ceil((y1 + this.hh) / RES_MM) - 1)];
  }
  free(x0: number, y0: number, x1: number, y1: number): boolean {
    const [i0, j0, i1, j1] = this.span(x0, y0, x1, y1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.taken[j * this.W + i]) return false;
    return true;
  }
  take(x0: number, y0: number, x1: number, y1: number, v = 1): void {
    const [i0, j0, i1, j1] = this.span(x0, y0, x1, y1);
    for (let j = j0; j <= j1; j++) this.taken.fill(v, j * this.W + i0, j * this.W + i1 + 1);
  }
  /** Give back what a courtyard took: courtyards never share a cell, so nothing else held it. */
  release(x0: number, y0: number, x1: number, y1: number): void {
    this.take(x0, y0, x1, y1, 0);
  }
  /** Take every cell that touches ground the artwork keeps. */
  keepOff(art: ArtKeep): void {
    for (let j = 0; j < this.H; j++)
      for (let i = 0; i < this.W; i++) {
        const x = -this.hw + i * RES_MM, y = -this.hh + j * RES_MM;
        if (art.hits(x, y, x + RES_MM, y + RES_MM)) this.taken[j * this.W + i] = 1;
      }
  }
}

type Spec = PartSpec;
/** A part a search found room for, not yet put down: what, where, its turn, footprint and the turn that faces a stroke. */
type Probe = { s: Spec; x: number; y: number; rot: Part['rot']; f: Foot; along: Part['rot'] | null };
/** What `put` returns while it only looks (`probe`): a stand-in, never added to the board. */
const PROBED = { kind: '', ref: '', x: 0, y: 0, rot: 0, cx: 0, cy: 0, h: 0, seed: 0, size: [], pads: [] } as Part;
/** At most this many spots a search weighs, at full Placement care, and the fewest beyond the first. */
const CARE_MOST = 16, CARE_LEAST = 3;
/** Kinds of part with a dark moulded or metal top, which draw darker than chip passives and connectors. */
const DARK_TOPS = new Set(['gull', 'qfn', 'bga', 'dip', 'sot', 'sot223', 'dpak', 'to220', 'to92', 'zif', 'diode', 'tantalum', 'sip', 'inductor', 'drum-inductor', 'mic', 'eprom']);
/** Salt for which sites take a sub-circuit, and which kind. */
const UNIT_SALT = 6247;
/** How likely a logic site starts an op-amp channel, a passive site a row of indicators, at full Sub-circuits. */
const OPAMP_SHARE = 0.3, LED_SHARE = 0.08;

const snap = (v: number) => Math.round(v / GRID) * GRID;
/** The area two boxes, [x0, y0, x1, y1] each, share. */
const overlap = (a0: number, b0: number, a1: number, b1: number, c0: number, d0: number, c1: number, d1: number) => Math.max(0, Math.min(a1, c1) - Math.max(a0, c0)) * Math.max(0, Math.min(b1, d1) - Math.max(b0, d0));
/** A set of zones as bits, for quick tests in hot loops. */
const zoneMask = (zones: number[]) => zones.reduce((m, z) => m | (1 << z), 0);
const inZones = (mask: number, zone: number) => zone >= 0 && ((mask >> zone) & 1) === 1;

export type Placement = { assemblies: Assembly[]; parts: Part[]; pads: Pad[]; holes: Board['holes']; fiducials: [number, number][] };

/** Bind a footprint and its pad exits to board indices after its placement has been accepted. */
export function addPart(
  parts: Part[],
  pads: Pad[],
  s: Spec,
  x: number,
  y: number,
  rot: Part['rot'],
  boardSeed: number,
  fill: number,
  f: Foot = footprint(s.kind, s.size)
): Part {
  const [cx, cy] = rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
  const i = parts.length;
  const seed = Math.floor(hash(Math.round(x * 100), Math.round(y * 100), boardSeed, 4021) * 1e9);
  const part: Part = { kind: s.kind, ref: '', x, y, rot, cx, cy, h: f.h, seed, size: s.size, sink: s.sink, pads: [], fill };
  for (const p of f.pads) {
    part.pads.push(pads.length);
    pads.push({ ...padAt(p, x, y, rot), round: p.round, net: 0, part: i, role: p.role });
  }
  parts.push(part);
  return part;
}

/** Where a footprint's pad lies on the board for a part at (x, y) turned `rot`: its middle, half sizes and way out. */
function padAt(p: Foot['pads'][number], x: number, y: number, rot: Part['rot']): Pick<Pad, 'x' | 'y' | 'hx' | 'hy' | 'out'> {
  const [ux, uy, vx, vy] = axes(rot);
  const [hx, hy] = rot % 2 ? [p.hb, p.ha] : [p.ha, p.hb];
  const out = p.out ? ([ux * p.out[0] + vx * p.out[1], uy * p.out[0] + vy * p.out[1]] as [number, number]) : undefined;
  return { x: x + ux * p.a + vx * p.b, y: y + uy * p.a + vy * p.b, hx, hy, out };
}

/** How far from a pin the part it acts on may stand, mm, beyond its courtyard. */
export const UNDER_REACH = 1.5;

/** The part under a point: the one whose courtyard holds it, nearest its middle, else the nearest courtyard within `UNDER_REACH`; −1 for none. */
export function partUnder(parts: readonly Part[], x: number, y: number): number {
  let best = -1, bs = Infinity;
  parts.forEach((p, i) => {
    const out = Math.max(0, Math.abs(x - p.x) - p.cx, Math.abs(y - p.y) - p.cy);
    const score = out > 0 ? UNDER_REACH + out : Math.hypot(x - p.x, y - p.y) / 1e3;
    if (out <= UNDER_REACH && score < bs) [best, bs] = [i, score];
  });
  return best;
}

/** Processors from the largest down, with the side of the square each needs. */
const PROCESSORS: (Spec & { span: number })[] = [
  { kind: 'bga', size: [27, 20, 2.4], span: 29 },
  { kind: 'gull', size: [...GULLS['LQFP-144']], span: 23 },
  { kind: 'bga', size: [17, 13, 1.9], span: 19 },
  { kind: 'gull', size: [...GULLS['LQFP-100']], span: 17 },
  { kind: 'gull', size: [...GULLS['LQFP-64']], span: 13 },
  { kind: 'bga', size: [10, 8, 1.4], span: 12 },
  { kind: 'gull', size: [...GULLS['LQFP-48']], span: 10 },
  { kind: 'qfn', size: [7, 0.9, 0.5, 12], span: 8.5 },
];

/** Parts a pin puts down on their own, by kind. */
const PINNED: Partial<Record<PinKindId, Spec>> = {
  radio: { kind: 'radio-module', size: [] },
  toroid: { kind: 'toroid', size: [] },
  coin: { kind: 'coin', size: [] },
  button: { kind: 'switch', size: [6, 5, 3.5] },
  slideSwitch: { kind: 'slide-switch', size: [] },
  dipSwitch: { kind: 'dip-switch', size: [8] },
  trimmer: { kind: 'trimmer', size: [] },
  encoder: { kind: 'encoder', size: [] },
  display: { kind: 'seven-segment', size: [] },
  sounder: { kind: 'sounder', size: [] },
  piezo: { kind: 'piezo', size: [] },
  pot: { kind: 'pot', size: [] },
  toggle: { kind: 'toggle', size: [] },
  coax: { kind: 'coax', size: [] },
  header: { kind: 'header', size: [8, 2] },
  testLoop: { kind: 'loop-tp', size: [] },
};

/** Connectors an edge pin puts on the board's edge, by kind. */
const EDGE_PARTS: Partial<Record<PinKindId, Spec>> = {
  usbc: { kind: 'usbc', size: [] },
  usba: { kind: 'usba', size: [] },
  rj45: { kind: 'rj45', size: [] },
  jack: { kind: 'jack', size: [] },
  terminal: { kind: 'terminal', size: [3] },
  sdslot: { kind: 'sdslot', size: [] },
  jst: { kind: 'jst', size: [4] },
  ffc: { kind: 'ffc', size: [] },
  edgeHeader: { kind: 'header', size: [8, 1] },
  edgeButton: { kind: 'tact-ra', size: [] },
};

/**
 * Parts a board carries only a few of, by the group they count in (one buzzer of either kind),
 * and how many: on a board of 100 cm², and more on a larger one by the square root of its
 * pictured area, or `one` whatever its size.
 */
const FEW: Record<string, { group: string; most: number; one?: boolean }> = {
  sounder: { group: 'buzzer', most: 1, one: true },
  piezo: { group: 'buzzer', most: 1, one: true },
  encoder: { group: 'encoder', most: 1, one: true },
  'radio-module': { group: 'radio-module', most: 1, one: true },
  'slide-switch': { group: 'slide-switch', most: 2 },
  'seven-segment': { group: 'seven-segment', most: 1 },
  'opto-slot': { group: 'opto-slot', most: 2 },
  pot: { group: 'pot', most: 2 },
  toggle: { group: 'toggle', most: 2 },
  header: { group: 'header', most: 3 },
  mic: { group: 'mic', most: 2 },
  photoresistor: { group: 'photoresistor', most: 2 },
  'drum-inductor': { group: 'drum-inductor', most: 3 },
  coax: { group: 'coax', most: 2 },
  tantalum: { group: 'tantalum', most: 4 },
  'reflective-sensor': { group: 'reflective-sensor', most: 2 },
  'loop-tp': { group: 'loop-tp', most: 3 },
};

/** Connectors that sit back from the edge by half a millimetre rather than standing out over it. */
const FLUSH = new Set(['sdslot', 'terminal', 'jst', 'ffc']);
/** How many grid steps either way an edge pin's connector may slide along the edge to find room. */
const EDGE_TRIES = 8;

/** How far from its pin a pinned part may stand, mm, beyond its own half size. */
const PIN_REACH = 6;
/** How far a turn pin's part may move to find room to turn, mm. */
const TURN_REACH = 3;
/** Salt for each pin's own stream of choices, so a pin changes nothing else the board chose. */
const PIN_SALT = 6151;
/** Salt for the stream that picks each part's variant: another look for the same kind of part. */
const VARY_SALT = 6833;
/** The tilt from which Nixie tubes are the kind read from the top, degrees. */
const NIXIE_TOP_TILT = 55;
/** Salt for the streams that place exotic parts, one per type. */
const EXOTIC_SALT = 7349;
/** Salts for the streams of choices of each filler site, each block's patch and each edge, so a change elsewhere moves nothing there. */
const SITE_SALT = 6211, PATCH_SALT = 6207, EDGE_SALT = 6205;
/** Salt for the order a filler visits its sites in. */
const ORDER_SALT = 6209;
/** Salts for the Layout style's choices: a tile's or block's turn, a block repeating one part, a section's technology, and connectors inside the board. */
const ALIGN_SALT = 6217, REPEAT_SALT = 6221, TECH_SALT = 6229, INNER_SALT = 6233;
/** Salt for the seed a mask gives the parts in its area, so a mask's seed 7 lays out its area unlike the board's seed 7. */
const AREA_SALT = 6239;
/** Extra clearance round each part at the airiest Spacing, mm, beyond what its courtyard keeps. */
const AIRY = 1.2;
/** A 4 × 4 ordered dither: the sites a repeating block keeps form a regular array, however full it is. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Connectors inside a board whose edge is hidden, per square root of 100 cm² of pictured board at 1× Connectors, and how far apart they stand, mm. */
const INNER_PER = 1.5, INNER_APART = 30;

/**
 * Where the automatic layout puts each exotic type: the blocks it suits, board mm² per part (or
 * row) at middling Density, the most on a board, and how far apart two stand, mm.
 */
const EXOTIC_PLACES: Record<ExoticTypeId, { zones: number[]; per: number; most: number; apart: number }> = {
  valves: { zones: [POWER, LOGIC, CORE], per: 6000, most: 3, apart: 40 },
  nixies: { zones: [LOGIC, CORE, PASSIVES], per: 20000, most: 2, apart: 60 },
  vfds: { zones: [LOGIC, CORE, PASSIVES], per: 20000, most: 1, apart: 70 },
  airCaps: { zones: [LOGIC, POWER, CORE], per: 10000, most: 2, apart: 40 },
  coreMemory: { zones: [CORE, LOGIC], per: 12000, most: 2, apart: 40 },
  airCoils: { zones: [POWER, PASSIVES, LOGIC, POUR], per: 1500, most: 8, apart: 12 },
  bareDies: { zones: [CORE, LOGIC, POUR], per: 3000, most: 4, apart: 18 },
  dekatrons: { zones: [LOGIC, CORE, PASSIVES], per: 16000, most: 2, apart: 60 },
  relays: { zones: [POWER, LOGIC], per: 8000, most: 3, apart: 35 },
  detectors: { zones: [PASSIVES, LOGIC, POUR], per: 10000, most: 2, apart: 40 },
  ferriteRods: { zones: [PASSIVES, LOGIC, POUR, CORE], per: 12000, most: 2, apart: 50 },
  spiderwebCoils: { zones: [PASSIVES, LOGIC, POUR], per: 8000, most: 3, apart: 32 },
  eproms: { zones: [CORE, LOGIC], per: 7000, most: 3, apart: 34 },
  waferSwitches: { zones: [LOGIC, POWER, PASSIVES], per: 11000, most: 2, apart: 40 },
  reedSwitches: { zones: [PASSIVES, LOGIC, POUR], per: 4500, most: 5, apart: 20 },
  humiditySensors: { zones: [PASSIVES, LOGIC, POUR], per: 5000, most: 4, apart: 22 },
  filamentLamps: { zones: [LOGIC, POWER, PASSIVES], per: 5000, most: 4, apart: 20 },
  potCores: { zones: [POWER, PASSIVES, LOGIC], per: 6500, most: 3, apart: 26 },
  movingMeters: { zones: [LOGIC, PASSIVES, POWER], per: 12500, most: 2, apart: 38 },
  flipDots: { zones: [LOGIC, CORE, PASSIVES], per: 12000, most: 2, apart: 38 },
  magicEyes: { zones: [LOGIC, POWER, PASSIVES], per: 13000, most: 2, apart: 35 },
  cameras: { zones: [LOGIC, CORE, POUR], per: 15000, most: 2, apart: 32 },
  pirSensors: { zones: [LOGIC, PASSIVES, POUR], per: 10000, most: 2, apart: 32 },
  rangefinders: { zones: [LOGIC, PASSIVES, CORE], per: 16000, most: 1, apart: 46 },
  fans: { zones: [POWER, CORE, LOGIC], per: 16000, most: 2, apart: 42 },
  speakers: { zones: [LOGIC, PASSIVES, POWER], per: 14000, most: 2, apart: 36 },
  vibrationMotors: { zones: [LOGIC, POWER, PASSIVES], per: 11000, most: 2, apart: 30 },
  opticalEncoders: { zones: [LOGIC, CORE, PASSIVES], per: 12000, most: 2, apart: 38 },
  transformers: { zones: [POWER, LOGIC, POUR], per: 9500, most: 3, apart: 34 },
  springTanks: { zones: [LOGIC, PASSIVES, POUR], per: 20000, most: 1, apart: 60 },
};

/** How the fillers are tuned to the picture: the camera and target, and the tone of a placement drawn without copper, over the target's grid. */
export type PartTuning = { cam: Camera; target: Target; measure: (placed: Placement) => Float32Array };

/** Passes of tuning the fillers, and how far the drawing may miss the picture, in tone, before a pass adds or takes away parts. */
const PART_PASSES = 2, PART_MISS = 0.12;
/** Salt for the streams and jitter of the parts the tuning passes add. */
const TUNE_SALT = 6201;
/** Widest stroke of strip ground the tuning passes leave open for corridor lanes, mm on paper. */
const LANE_WIDTH = 8;

/**
 * Lay out the parts of a board over its plan. `masks` can set Technology, Density, Likeness, the
 * part mix, heat sinks and rules for types of component for parts of the board. `pins` are placed first, each at the free spot
 * nearest it, and `outcomes` records which found room. Nothing is placed on ground `art` keeps.
 * `tune` draws the board and adds small parts where it came out too light, and takes fillers
 * away where too dark. `lines`, the picture's line direction over the plan, turns rows to follow
 * the picture when Alignment asks.
 */
export function place(hw: number, hh: number, plan: Plan, set: Settings, edge: boolean, guidance?: { cam: Camera; flow: Flow; target: Target; strips?: boolean; paperClear?: (x: number, y: number) => boolean; measure?: (placed: Placement) => Float32Array; bankReport?: BankReport; stripTurns?: number[] }, masks?: MaskField, pins: readonly PlacedPin[] = [], outcomes: PinOutcomes = {}, art?: ArtKeep, tune?: PartTuning, lines?: Flow, stack?: PlaceStack): Placement {
  const occ = new Occupancy(hw, hh);
  if (art) occ.keepOff(art);
  let rnd = sequence(set.seed * 7919 + 17);
  const parts: Part[] = [];
  const pads: Pad[] = [];
  const holes: Board['holes'] = [];
  const fiducials: [number, number][] = [];
  const accepts = partMix(set, masks);
  const kept = partTypes(set.partsOff);
  const rules = partRules(set, masks);
  // Where the part being looked for was chosen, so a rule's likelihood is drawn once for it
  // however many spots round it are tried; null uses each spot's own.
  let anchor: [number, number] | null = null;
  // Whether parts are being put down by a filler, where a likelier type may take another's place.
  let filling = false;
  // Why the last `fits` was turned away by a rule, if it was.
  let refused: Refusal | null = null;
  // Technology and Density where the part being placed stands: `here()` sets them for each site.
  let density = set.density;
  let era = set.era;
  // Where the part being placed stands, for the section Technology grouping reads.
  let atX = 0, atY = 0;
  const here = (x: number, y: number) => {
    atX = x;
    atY = y;
    if (!masks) return;
    density = masks.at('density', x, y);
    era = masks.at('era', x, y);
  };
  const sinksAt = (x: number, y: number) => (masks ? masks.on('heatsinks', x, y) : set.heatsinks);
  // Masks with a seed of their own choose the parts in their area again (`ImageMask.seed`).
  const seeded = !!masks?.seeded;
  /** The seed each choice at a position draws from: a mask's own where one gives its area a seed, else the board's. */
  const seedAt = (x: number, y: number): number => {
    const own = seeded ? masks!.seedAt(x, y) : undefined;
    return own === undefined ? set.seed : Math.floor(hash(own, AREA_SALT) * 1e9);
  };

  const zoneAt = (x: number, y: number) => {
    const c = cellAt(plan, x, y);
    return c < 0 ? -1 : plan.zone[c];
  };
  const fillAt = (x: number, y: number) => {
    const c = cellAt(plan, x, y);
    return c < 0 ? 0 : plan.fill[c];
  };
  // Each plan cell's block: the connected patch of its zone, named by its first cell, with the patch's mean fill.
  const patchOf = new Int32Array(plan.W * plan.H).fill(-1);
  const patchFill = new Map<number, number>();
  for (let k = 0; k < patchOf.length; k++) {
    if (patchOf[k] >= 0) continue;
    const cells = [k];
    patchOf[k] = k;
    let sum = 0;
    for (let h = 0; h < cells.length; h++) {
      const c = cells[h], i = c % plan.W, j = (c - i) / plan.W;
      sum += plan.fill[c];
      for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (ii < 0 || jj < 0 || ii >= plan.W || jj >= plan.H) continue;
        const q = jj * plan.W + ii;
        if (patchOf[q] < 0 && plan.zone[q] === plan.zone[k]) {
          patchOf[q] = k;
          cells.push(q);
        }
      }
    }
    patchFill.set(k, sum / cells.length);
  }
  const blockAt = (x: number, y: number) => {
    const c = cellAt(plan, x, y);
    return c < 0 ? -1 : patchOf[c];
  };
  // Layout style: Spacing scales row pitch and the gaps beside a host, and above 1× keeps a clearance round every part.
  const spacing = set.spacing ?? 1;
  const clear = Math.max(0, spacing - 1) * AIRY;
  const gapOf = (gap: number) => gap * Math.min(1, spacing) + clear;
  const groups = set.techGroups ?? 0;
  const sizeTone = set.sizeTone ?? 0;
  const care = set.care ?? 0;
  const subCircuits = set.subCircuits ?? 0;
  /**
   * Whether the part being chosen is an older, through-hole one, by Technology times `scale`. A
   * share of parts, Technology grouping's, take their block's choice rather than their own, so
   * through-hole parts gather in whole sections. It draws from `rnd` either way.
   */
  const aged = (scale = 1): boolean => {
    if (!(era > 0)) return false;
    const r = rnd();
    const seed = groups > 0 ? seedAt(atX, atY) : set.seed;
    if (groups > 0 && hash(Math.round(atX * 10), Math.round(atY * 10), seed, TECH_SALT) < groups) {
      const b = blockAt(atX, atY);
      if (b >= 0) return hash(b, seed, TECH_SALT + 1) < era * scale;
    }
    return r < era * scale;
  };
  /** The share of a rectangle on zones in `allowed`. */
  const share = (x0: number, y0: number, x1: number, y1: number, allowed: number[]) => {
    let hit = 0, all = 0;
    const step = Math.min(plan.cell / 2, Math.max(0.5, (x1 - x0) / 4), Math.max(0.5, (y1 - y0) / 4));
    const mask = zoneMask(allowed);
    for (let y = y0 + step / 2; y < y1; y += step)
      for (let x = x0 + step / 2; x < x1; x += step) {
        all++;
        if (inZones(mask, zoneAt(x, y))) hit++;
      }
    return all ? hit / all : 0;
  };
  // Likeness lets parts spill less over the edges of their blocks.
  const needAt = (x: number, y: number) => 0.6 + 0.3 * (masks ? masks.at('likeness', x, y) : set.likeness);

  /**
   * `swap` lets a likelier type take the place of a part its rule turns away (by default in the
   * fillers); `chosen` marks such a part, which rules no longer weigh. `fixed` keeps the turn given,
   * as along an edge, where a rule's turn would stand the part off the board.
   */
  type PutOptions = { edge?: boolean; need?: number; pinned?: boolean; swap?: boolean; chosen?: boolean; fixed?: boolean };
  /** Whether a part fits: a type that is on and its rule allows here, on the board, clear of others and enough on its zones. A pinned part (`pinned`) goes wherever there is room, whatever its type or size. */
  const fits = (s: Spec, x: number, y: number, rot: Part['rot'], allowed: number[] | null, opts: PutOptions = {}): Foot | null => {
    refused = null;
    if (!opts.pinned && kept && !kept(s.kind, s.size)) return null;
    if (rules && !opts.pinned && !opts.chosen && (refused = rules.refuses(s, x, y, anchor ?? [x, y]))) return null;
    const f = footprint(s.kind, s.size);
    const [cx, cy] = rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
    const x0 = x - cx, y0 = y - cy, x1 = x + cx, y1 = y + cy;
    if (!opts.pinned && accepts && !accepts(cx, cy, x, y)) return null;
    const margin = opts.edge ? -3 : EDGE;
    if (x0 < -hw + margin || x1 > hw - margin || y0 < -hh + margin || y1 > hh - margin) return null;
    const c = opts.pinned || opts.edge ? 0 : clear;
    if (!occ.free(x0 - c, y0 - c, x1 + c, y1 + c)) return null;
    // Under a deck only what fits under it, and nothing hot or meant to be seen, reached or plugged.
    // A notched deck is cut round what reaches only a little way under its edge.
    if (stack?.under.length && !LINK_PART_KINDS.has(s.kind)) {
      const near = s.sink ? SINK_APART : 0;
      for (const u of stack.under) {
        if (x1 <= u.x0 - near || x0 >= u.x1 + near || y1 <= u.y0 - near || y0 >= u.y1 + near) continue;
        if ((barredUnder(s) || f.h > u.headroom) && !notchFor(u, x0, y0, x1, y1)) {
          u.refused.add(s.kind);
          refused = 'chance';
          return null;
        }
      }
    }
    if (allowed && share(x0, y0, x1, y1, allowed) < (opts.need ?? needAt(x, y))) return null;
    if (guidance && !guidance.strips && !opts.pinned) {
      const { cam, target } = guidance;
      for (const z of [0, f.h * set.heightScale])
        for (const dx of [-cx + 0.2, 0, cx - 0.2])
          for (const dy of [-cy + 0.2, 0, cy - 0.2]) {
            const tone = toneAt(target, cam.sx(x + dx, y + dy), cam.sy(x + dx, y + dy, z));
            if (tone === null || tone > 0.98) return null;
          }
    }
    return f;
  };
  /**
   * A part in a size its type's rule allows here: itself, the nearest in size of its type, or null.
   * A pinned part keeps its own when no size is allowed: the pin asked for it. Edge connectors are
   * sized before they are placed, as their size sets where they stand.
   */
  const sized = (s: Spec, x: number, y: number, pinned = false): Spec | null => (rules ? rules.sized(s, x, y) ?? (pinned ? s : null) : s);
  /** The quarter turn a part takes here for its type's rule: `rot`, or a quarter turn on from it. */
  const turned = (s: Spec, rot: Part['rot'], x: number, y: number): Part['rot'] => (rules ? rules.turned(s, rot, x, y, anchor ?? [x, y], readingTurn() as 0 | 1) : rot);
  // Image-strip ground in nominal pour, where corridor lanes may run between chips: dark by the
  // plan's cell, as the corridor pass reads it, or by the source, for thin strokes.
  const strips = guidance?.strips ? guidance : null;
  const onStrip = strips && ((x: number, y: number) => {
    const c = cellAt(plan, x, y);
    if (c < 0 || plan.zone[c] !== POUR || (plan.asked?.[c] ?? -1) >= 0 || (masks?.at('routing', x, y) ?? set.routing) <= 4 || strips.paperClear?.(x, y)) return false;
    return (plan.weight[c] >= 0.15 && plan.tone[c] <= 0.68) || (strips.flow.toneAt?.(x, y) ?? 1) < 0.68;
  });
  // Dual-row chips turned to face a signal row along their stroke.
  const alongStroke = new Set<Part>();
  const strokeTurns = new Map<string, Part['rot'] | null>();
  /**
   * The quarter turn that faces a dual-row chip's signal rows along a dark strip beginning within
   * 3 mm of its body and at least 10 mm long, as a corridor lane needs: `rot` or a quarter turn on
   * from it, or null when there is no such strip or the chip already faces it. The strip runs with
   * the picture's direction, as the corridor pass asks, or is a stroke longer than it is wide, as on
   * transparent pictures, which give no direction.
   */
  const strokeTurn = (s: Spec, x: number, y: number, rot: Part['rot']): Part['rot'] | null => {
    if (!onStrip || !strips || (s.kind !== 'gull' && s.kind !== 'dip' && s.kind !== 'zif')) return null;
    const key = `${s.kind}:${s.size.join(',')}:${x}:${y}`;
    let best = strokeTurns.get(key);
    if (best === undefined) {
      best = null;
      const f = footprint(s.kind, s.size);
      // Signal rows on the two long sides only: pins facing across the length, both ways.
      const dual = f.pads.every((q) => !q.out || q.out[0] === 0) && f.pads.some((q) => q.out?.[1] === 1) && f.pads.some((q) => q.out?.[1] === -1);
      const step = GRID / 2, start = Math.max(f.hl, f.hw) + 3, flow = strips.flow;
      const rays: { run: number; ux: number; uy: number; at: number; along: number }[] = [];
      for (let k = 0; dual && k < 32; k++) {
        const a = (k * Math.PI) / 16, ux = Math.cos(a), uy = Math.sin(a);
        // Diagonals face both rows' ways equally, so they ask for no turn.
        if (Math.abs(Math.abs(ux) - Math.abs(uy)) < 0.05) continue;
        let d = step;
        while (d <= start && !onStrip(x + ux * d, y + uy * d)) d += step;
        if (d > start) continue;
        const from = d;
        let along = 0, n = 0;
        while (d - from < 45 && onStrip(x + ux * (d + step), y + uy * (d + step))) {
          d += step;
          const c = cellAt(plan, x + ux * d, y + uy * d);
          along += flow.strength[c] * Math.max(0, (Math.abs(flow.dx[c] * ux + flow.dy[c] * uy) - 0.75) * 4);
          n++;
        }
        if (d - from >= 10) rays.push({ run: d - from, ux, uy, at: from + (d - from) / 2, along: n ? along / n : 0 });
      }
      rays.sort((p, q) => q.run - p.run);
      const contours = masks?.at('contours', x, y) ?? set.contours;
      for (const r of rays) {
        let ok = r.along >= 0.55 - 0.22 * contours;
        if (!ok) {
          const st = strokeAt(x + r.ux * r.at, y + r.uy * r.at, onStrip);
          ok = st.width <= 16 && st.run >= 1.6 * st.width && Math.abs(st.ux * r.ux + st.uy * r.uy) > 0.9;
        }
        // The rows face ±b, which a turn of 0 lays along y.
        if (ok) {
          best = Math.abs(r.uy) > Math.abs(r.ux) ? 0 : 1;
          break;
        }
      }
      strokeTurns.set(key, best);
    }
    return best === null || best % 2 === rot % 2 ? null : (((rot + 1) % 4) as Part['rot']);
  };
  /**
   * Placement care weighs several spots before taking one. While `probe` is a list, `put` only
   * looks: what would be put down is added to it and a stand-in returned. While `replay` is one,
   * `put` puts down the next of it, whatever it is asked for, so a search's own code puts down the
   * spot that was chosen.
   */
  let probe: Probe[] | null = null;
  let replay: Probe[] | null = null;
  /** Put down what `fits` found room for: take its ground and add it to the board. */
  const commit = ({ s, x, y, rot, f, along }: Probe): Part => {
    const [cx, cy] = rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
    occ.take(x - cx, y - cy, x + cx, y + cy);
    const part = addPart(parts, pads, s, x, y, rot, seedAt(x, y), fillAt(x, y), f);
    if (rot === along) {
      alongStroke.add(part);
      guidance?.stripTurns?.push(parts.length - 1);
    }
    return part;
  };
  /** Put a part down if it `fits`, in a size and turn its rule allows, or one of a likelier type in its place. */
  const put = (s0: Spec, x: number, y: number, rot0: Part['rot'], allowed: number[] | null, opts: PutOptions = {}): Part | null => {
    if (replay) {
      const next = replay.shift();
      return next ? commit(next) : null;
    }
    const s = opts.edge || opts.chosen ? s0 : sized(s0, x, y, opts.pinned);
    if (!s) return null;
    let rot = opts.edge || opts.fixed ? rot0 : turned(s, rot0, x, y);
    // Before the layout's turn, the one facing a stroke: unless a rule turns the part its own way.
    const along = opts.edge || opts.fixed || opts.pinned ? null : strokeTurn(s, x, y, rot);
    let f: Foot | null = null;
    if (along !== null && turned(s, along, x, y) === along && (f = fits(s, x, y, along, allowed, opts))) rot = along;
    else f = fits(s, x, y, rot, allowed, opts);
    if (!f) {
      if (refused !== 'chance' || !rules || !(opts.swap ?? filling)) return null;
      for (const other of rules.swaps(s, x, y, kept)) {
        const p = put(other, x, y, rot0, allowed, { ...opts, chosen: true, swap: false });
        if (p) return p;
      }
      return null;
    }
    if (probe) {
      probe.push({ s, x, y, rot, f, along });
      return PROBED;
    }
    return commit({ s, x, y, rot, f, along });
  };

  let vary = sequence(set.seed * 7919 + VARY_SALT);
  /**
   * Give what is placed next streams of its own, from where it stands and the `seed` there, so that
   * what is chosen here doesn't hang on how many choices were made before it elsewhere: a slider
   * then changes the board a little at a time rather than drawing it all again.
   */
  const own = (seed: number, ...at: number[]) => {
    const s = Math.floor(hash(...at, seed) * 1e9);
    rnd = sequence(s);
    vary = sequence(s + VARY_SALT);
  };
  /** Another look for some kinds of part, drawn from a stream of its own so that choosing one moves nothing else. */
  const variant = (s: Spec, old = false): Spec => {
    const v = vary();
    switch (s.kind) {
      case 'header': return v < (s.size[1] === 1 ? 0.25 : 0.3) ? { ...s, size: [s.size[0], s.size[1], 1] } : s;
      case 'switch': return v < 0.3 ? { ...s, size: [12, 7.3, 0, 1] } : s;
      case 'encoder':
      case 'pot': return v < 0.5 ? { ...s, size: [1] } : s;
      case 'trimmer': return v < 0.4 ? { ...s, size: [1] } : s;
      case 'to92': return v < 0.25 ? { ...s, size: [1] } : s;
      case 'to220': return v < (old ? 0.3 : 0.4) ? { ...s, size: [1], sink: false } : s;
      case 'jst': return v < 0.4 ? { ...s, size: [s.size[0], 1] } : s;
      case 'bga': return !s.sink && v < 0.35 ? { ...s, size: [s.size[0], s.size[1], s.size[2], 1] } : s;
      case 'crystal': return old && s.size[3] === 0 && v < 0.4 ? { ...s, size: [11, 4.65, 13.5, 2] } : s;
      default: return s;
    }
  };
  /** A switching regulator's catch diode: on older boards often a moulded axial one. */
  const diode = (old: boolean): Spec => (old && vary() < 0.6 ? { kind: 'axial', size: [...AXIALS.rectifier] } : { kind: 'diode', size: [4.3, 2.6, 2.1] });

  /**
   * Chips once took their lettering from this stream: they take the same draws still, so every
   * seed lays out the board it always did. Their marking is now made when they are drawn (`markings.ts`).
   */
  const spent = (lines: number): Record<string, never> => {
    for (let i = 0; i < (lines > 1 ? 5 : 3); i++) rnd();
    return {};
  };

  // The passive size real boards of this zoom would show, larger on older boards.
  const chip: ChipSize = set.zoom >= 5 ? '0402' : set.zoom >= 2.2 ? '0603' : '0805';
  const passive = (cls: number, size: ChipSize = chip): Spec => {
    if (aged()) {
      if (cls === BEAD && vary() < 0.5) return { kind: 'axial', size: [...AXIALS.signal] };
      if (cls === RES || cls === BEAD) return { kind: 'axial', size: [...AXIALS.resistor] };
      if (cls === CAP) {
        const pick = rnd();
        return pick < 0.28 ? { kind: 'film', size: [] } : { kind: 'disc', size: [pick < 0.64 ? 5 : 6] };
      }
      if (cls === LED) return { kind: 'led-th', size: [rnd() < 0.5 ? 3 : 5] };
    }
    return { kind: 'chip', size: [...CHIPS[size], cls] };
  };
  /** A through-hole processor: a 40- or 28-pin DIP, often in a socket, now and then locked in a ZIF socket. */
  const oldProcessor = (span: number): Spec => {
    const pins = span > 15 ? 40 : 28, r = rnd();
    return r < 0.15 ? { kind: 'zif', size: [pins, 1] } : { kind: 'dip', size: r < 0.55 ? [pins, 1] : [pins] };
  };
  const transistor = (): Spec => aged() ? variant({ kind: 'to92', size: [] }) : { kind: 'sot', size: [3] };

  /**
   * Spiral out from a point on the grid until `at` succeeds, within `reach` mm. With Placement care,
   * `at` is first only asked whether it would succeed, at the first spot that does and at more
   * spots in the rings beyond it, and then made to succeed at the best of them (`spotScore`).
   * `scored` false always takes the first: a pin's part goes nearest its pin.
   */
  const near = (x: number, y: number, reach: number, at: (x: number, y: number) => boolean, scored = true) => {
    const x0 = snap(x), y0 = snap(y);
    const rings = Math.ceil(reach / GRID);
    const outer = anchor;
    anchor ??= [x0, y0];
    try {
      if (!scored || care <= 0 || probe || replay) {
        for (let r = 0; r <= rings; r++)
          for (let dj = -r; dj <= r; dj++)
            for (let di = -r; di <= r; di++) {
              if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
              if (at(x0 + di * GRID, y0 + dj * GRID)) return true;
            }
        return false;
      }
      const found: { x: number; y: number; recs: Probe[] }[] = [];
      const most = Math.round(CARE_LEAST + (CARE_MOST - CARE_LEAST) * care);
      let last = rings;
      search: for (let r = 0; r <= last; r++)
        for (let dj = -r; dj <= r; dj++)
          for (let di = -r; di <= r; di++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
            const px = x0 + di * GRID, py = y0 + dj * GRID;
            probe = [];
            const ok = at(px, py);
            const recs = probe;
            probe = null;
            if (!ok || !recs.length) continue;
            // The rings beyond the first spot that fits, more of them with more care and a wider search.
            if (!found.length) last = Math.min(rings, r + Math.max(1, Math.round(care * Math.max(2, rings / 3))));
            found.push({ x: px, y: py, recs });
            if (found.length >= most) break search;
          }
      if (!found.length) return false;
      let best = found[0], bs = -Infinity;
      for (const c of found) {
        const v = c.recs.reduce((sum, rec) => sum + spotScore(rec, x0, y0, reach), 0) / c.recs.length;
        if (v > bs) [best, bs] = [c, v];
      }
      replay = best.recs.slice();
      try {
        return at(best.x, best.y);
      } finally {
        replay = null;
      }
    } finally {
      anchor = outer;
    }
  };

  // Which way a raised body hides the board, as the camera sees it: a top at height z covers the
  // ground z × lift on from under it along (sb, cb) (`Camera.sy`).
  const sb = Math.sin((set.bearing * Math.PI) / 180), cb = Math.cos((set.bearing * Math.PI) / 180);
  const lift = 1 / Math.tan((set.tilt * Math.PI) / 180);
  /** How dark a part draws, 0 to 1: dark-topped packages most, then chip passives, then light shells, taller ones a little more for their walls. */
  const inkOf = (kind: string, h: number) => (DARK_TOPS.has(kind) ? 0.75 : kind === 'chip' ? 0.5 : 0.35) + Math.min(0.2, h / 40);
  /**
   * How well a part sits at a spot a search found, higher being better. It weighs how near the
   * picture's darkness under it comes to how dark the part draws, how it lines up with the parts
   * round it, how close it stands to where the search began or the part it serves (`ox`, `oy`, as
   * a share of `reach`), and how much its raised body would hide of the lower parts behind it, or
   * taller ones of it.
   */
  const spotScore = ({ s, x, y, rot, f }: Probe, ox: number, oy: number, reach: number): number => {
    const [cx, cy] = rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
    const hs = masks ? masks.at('heightScale', x, y) : set.heightScale;
    let dark = 0, n = 0;
    for (const i of [-0.7, 0, 0.7])
      for (const j of [-0.7, 0, 0.7]) {
        const c = cellAt(plan, x + i * cx, y + j * cy);
        if (c < 0) continue;
        dark += 1 - plan.tone[c];
        n++;
      }
    const tone = n ? -Math.abs(dark / n - inkOf(s.kind, f.h * hs)) : 0;
    const away = Math.hypot(x - ox, y - oy) / Math.max(2 * GRID, reach);
    // The ground its body covers on the sheet, beyond its own.
    const z = f.h * hs * lift;
    const l = x - cx + Math.min(0, z * sb), r = x + cx + Math.max(0, z * sb), d = y - cy + Math.min(0, z * cb), t = y + cy + Math.max(0, z * cb);
    let lined = 0, hidden = 0;
    for (const q of parts) {
      const qz = q.h * hs * lift, ax = Math.abs(q.x - x), ay = Math.abs(q.y - y);
      if (ax > cx + q.cx + Math.max(z, qz) + 6 || ay > cy + q.cy + Math.max(z, qz) + 6) continue;
      // Lined up with a neighbour turned the same way: its middle, or else one of its sides.
      if (q.rot % 2 === rot % 2 && ax < cx + q.cx + 6 && ay < cy + q.cy + 6) {
        if (ax < 0.05 || ay < 0.05) lined += 1;
        else if (Math.abs(q.x - q.cx - x + cx) < 0.05 || Math.abs(q.x + q.cx - x - cx) < 0.05 || Math.abs(q.y - q.cy - y + cy) < 0.05 || Math.abs(q.y + q.cy - y - cy) < 0.05) lined += 0.5;
      }
      if (qz < z) hidden += overlap(l, d, r, t, q.x - q.cx, q.y - q.cy, q.x + q.cx, q.y + q.cy) / (4 * q.cx * q.cy);
      else if (qz > z) hidden += overlap(q.x - q.cx + Math.min(0, qz * sb), q.y - q.cy + Math.min(0, qz * cb), q.x + q.cx + Math.max(0, qz * sb), q.y + q.cy + Math.max(0, qz * cb), x - cx, y - cy, x + cx, y + cy) / (4 * cx * cy);
    }
    return tone + 0.35 * Math.min(1, lined / 2) - 0.5 * away - 0.8 * Math.min(1.5, hidden);
  };

  /** Put a part beside another, against one of its sides, turned to run along it. */
  const beside = (host: Part, s0: Spec, allowed: number[] | null, sides = [0, 1, 2, 3], gap = 0.5, slide = 0): Part | null => {
    const s = sized(s0, host.x, host.y);
    if (!s) return null;
    const f = footprint(s.kind, s.size);
    const outer = anchor;
    // With Placement care, every spot along the sides is weighed and the best taken, the sides
    // listed first a little favoured; without, the first that fits.
    const weigh = care > 0 && !probe && !replay;
    let best: Probe | null = null, bs = -Infinity;
    try {
      for (const [si, side] of sides.entries()) {
        const [nx, ny] = [[1, 0], [0, 1], [-1, 0], [0, -1]][side];
        // Along a side, the part's length runs with the side, unless its rule turns it.
        anchor = [host.x + nx * host.cx, host.y + ny * host.cy];
        const rot = turned(s, (side % 2 ? 0 : 1) as Part['rot'], host.x, host.y);
        const [cx, cy] = rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
        const dist = (nx ? host.cx + cx : host.cy + cy) + gapOf(gap);
        const span = (nx ? host.cy : host.cx) - (nx ? cy : cx);
        // A rule's likelihood and turn are drawn once for each side, wherever along it the part is tried.
        for (const [ti, t] of [slide, -slide, span * 0.5, -span * 0.5, span, -span, 0].entries()) {
          const x = host.x + nx * dist + (nx ? 0 : t), y = host.y + ny * dist + (ny ? 0 : t);
          // A part's company stays its own type: no likelier type takes its place.
          if (!weigh) {
            const p = put(s, x, y, rot, allowed, { need: 0.3, swap: false, fixed: true });
            if (p) return p;
            continue;
          }
          probe = [];
          put(s, x, y, rot, allowed, { need: 0.3, swap: false, fixed: true });
          const rec = probe[0];
          probe = null;
          if (!rec) continue;
          const v = spotScore(rec, host.x, host.y, Math.max(host.cx, host.cy) + Math.max(cx, cy) + gapOf(gap)) - 0.08 * si - 0.01 * ti;
          if (v > bs) [best, bs] = [rec, v];
        }
      }
      return best ? commit(best) : null;
    } finally {
      anchor = outer;
    }
  };

  /** A processor's company: a capacitor by each side, its crystal with two load capacitors, and often a reset button. `zones` null puts them anywhere there is room. */
  const dress = (h: Part, old: boolean, zones: number[] | null) => {
    // Decoupling: a capacitor by each side's power pins, more round a bigger chip.
    const per = Math.max(1, Math.round(Math.max(h.cx, h.cy) / 5));
    for (let side = 0; side < 4; side++)
      for (let k = 0; k < per; k++) beside(h, passive(CAP, '0402'), zones, [side], 0.4, ((k + 0.5) / per - 0.5) * 2 * Math.max(h.cx, h.cy) * 0.8);
    // The crystal and its two load capacitors close by.
    const xtal: Spec = old ? { kind: 'crystal', size: [11.4, 4.7, 3.6, 0] } : rnd() < 0.5 ? { kind: 'crystal', size: [3.2, 2.5, 0.8, 1] } : { kind: 'crystal', size: [11.4, 4.7, 3.6, 0] };
    const y = beside(h, variant(xtal, old), zones, [Math.floor(rnd() * 4), 0, 1, 2, 3], 1.5);
    if (y) {
      beside(y, passive(CAP), zones && [CORE, LOGIC, PASSIVES, POWER], [0, 2, 1, 3], 0.4);
      beside(y, passive(CAP), zones && [CORE, LOGIC, PASSIVES, POWER], [2, 0, 3, 1], 0.4);
    }
    // A reset button and a few pull-ups on most processor boards.
    if (rnd() < 0.5) beside(h, variant({ kind: 'switch', size: [6, 5, 3.5] }), zones && [CORE, LOGIC, PASSIVES], [Math.floor(rnd() * 4)], 3);
    // Now and then a 32 kHz watch crystal for a real-time clock as well.
    if (vary() < 0.3) beside(h, { kind: 'crystal', size: [6, 2, 2, 3] }, zones, [0, 1, 2, 3], 1);
  };

  /** An exotic part of a type, in one of its sizes, drawn from `rnd`. */
  const exotic = (t: ExoticTypeId): Spec => {
    const r = rnd();
    switch (t) {
      case 'valves': return { kind: 'valve', size: [r < 0.3 ? 1 : 0] };
      case 'coreMemory': return { kind: 'core-memory', size: [r < 0.45 ? 12 : 8] };
      case 'airCoils': return { kind: 'air-coil', size: [4 + Math.floor(r * 6), [1.8, 2.5, 3.2][Math.floor(rnd() * 3)]] };
      case 'bareDies': return { kind: 'die', size: r < 0.35 ? [5, 10, 1] : r < 0.7 ? [4, 8] : [6, 12] };
      case 'relays': return { kind: 'relay', size: [r < 0.4 ? 2 : 1] };
      default: {
        const variants = PARTS[t];
        const spec = variants[Math.floor(r * variants.length)];
        return { kind: spec.kind, size: [...spec.size] };
      }
    }
  };
  const rightX = guidance?.cam.cb ?? cb, rightY = -(guidance?.cam.sb ?? sb);
  /** Which way a row of parts runs to read left to right on the sheet, a unit step along x or y. */
  const readingStep = (): [number, number] => Math.abs(rightX) >= Math.abs(rightY) ? [Math.sign(rightX), 0] : [0, Math.sign(rightY)];
  /** The side of the drawing, as seen on the sheet, that a board edge facing `normal` lies on. */
  const sideOf = ([nx, ny]: [number, number]): EdgeSide => {
    // Across the sheet, and up it (far) as the camera's tilt foreshortens it.
    const across = nx * rightX + ny * rightY, up = (ny * rightX - nx * rightY) * Math.sin((set.tilt * Math.PI) / 180);
    return Math.abs(across) >= Math.abs(up) ? (across > 0 ? 'right' : 'left') : up > 0 ? 'far' : 'near';
  };
  /** The quarter turn that lays a part's length across the sheet, so what is on it reads along it. */
  const readingTurn = (): Part['rot'] => (readingStep()[0] ? 0 : 1);
  /** Displays read across the sheet. A pin can take the other axis if space is tight. */
  const exoticTurns = (t: ExoticTypeId, pinned: boolean): Part['rot'][] => {
    if (t === 'airCaps' || t === 'detectors') return pinned ? [0, 1, 2, 3] : [Math.floor(rnd() * 4) as Part['rot']];
    if (t !== 'vfds' && t !== 'movingMeters' && t !== 'flipDots') return [0, 1];
    // A VFD turns the lettering itself. Turn the whole meter or dot matrix upright.
    const x = t !== 'vfds' && rightX < 0 ? 2 : 0;
    const y = t !== 'vfds' && rightY < 0 ? 3 : 1;
    const turns: Part['rot'][] = readingTurn() === 0 ? [x, y] : [y, x];
    return pinned ? turns : [turns[0]];
  };
  /**
   * A row of parts centred near (x, y), each `pitch` on from the last in reading order: the first
   * of `counts` (all of them, then fewer) that fits. Returns how many were put down.
   */
  const putRow = (given: Spec[], x: number, y: number, reach: number, allowed: number[] | null, opts0: PutOptions, counts = given.map((_, i) => given.length - i), rot0: Part['rot'] = 0): number => {
    const specs = given.map((s) => sized(s, x, y, opts0.pinned));
    if (!specs.every((s): s is Spec => !!s)) return 0;
    // The row turns as one, as its first part's rule asks.
    const rot = turned(specs[0], rot0, x, y);
    const opts = { ...opts0, fixed: true };
    const [sx, sy] = readingStep();
    const f = footprint(specs[0].kind, specs[0].size);
    const pitch = Math.ceil((((sx !== 0) === (rot % 2 === 0) ? f.hl : f.hw) * 2 + gapOf(0.4)) / GRID) * GRID;
    for (const n of counts) {
      const ok = near(x - sx * pitch * (n - 1) / 2, y - sy * pitch * (n - 1) / 2, reach, (px, py) => {
        for (let i = 0; i < n; i++) if (!fits(specs[i], px + sx * pitch * i, py + sy * pitch * i, rot, allowed, opts)) return false;
        for (let i = 0; i < n; i++) put(specs[i], px + sx * pitch * i, py + sy * pitch * i, rot, allowed, opts);
        return true;
      });
      if (ok) return n;
    }
    return 0;
  };
  /** Nixie tubes showing a time of day, hours and minutes, and seconds on a row of six; read from the top in a steep view. */
  const nixieRow = (n: number): Spec[] => {
    const h = Math.floor(rnd() * 24), m = Math.floor(rnd() * 60), sec = Math.floor(rnd() * 60);
    const top = set.tilt >= NIXIE_TOP_TILT ? 1 : 0;
    return [h / 10, h % 10, m / 10, m % 10, sec / 10, sec % 10].slice(0, n).map((d) => ({ kind: 'nixie', size: [Math.floor(d), top] }));
  };
  /** Dekatrons holding a count, one decade each, the glow on the cathode of its digit or, now and then, passing a guide on its way. */
  const dekatronRow = (n: number): Spec[] => {
    const count = Math.floor(rnd() * 10 ** n);
    return Array.from({ length: n }, (_, i) => {
      const d = Math.floor(count / 10 ** (n - 1 - i)) % 10;
      return { kind: 'dekatron', size: [d * 3 + (rnd() < 0.2 ? 1 : 0)] };
    });
  };
  /** A bank of relays standing side by side across the row. */
  const relayTurn = (): Part['rot'] => (readingStep()[0] ? 1 : 0);

  // The posts and the link's half of each deck standing on this board come first, so that they
  // meet the deck where it stands; they take the place of mounting holes they cover. A link stands
  // where its deck was sited, so a shaped deck's outline keep gives way to it.
  if (stack) {
    for (const l of stack.links) {
      const f = footprint(l.kind, l.size);
      const [cx, cy] = l.rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
      occ.release(l.x - cx, l.y - cy, l.x + cx, l.y + cy);
    }
    for (const [x, y] of stack.holes) {
      holes.push({ x, y, r: 1.6, ring: 3 });
      occ.take(x - POST_KEEP, y - POST_KEEP, x + POST_KEEP, y + POST_KEEP);
    }
    stack.links.forEach((l, i) => {
      stack.placed[i] = !!put(l, l.x, l.y, l.rot, null, { pinned: true, fixed: true, edge: l.edge });
    });
  }

  // Mounting holes in the corners, kept clear round their pads, and fiducials beside three of them.
  if (edge && set.mountingHoles && Math.min(hw, hh) > 18) {
    const inset = Math.min(4, Math.min(hw, hh) * 0.12);
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = sx * (hw - inset), y = sy * (hh - inset);
      // Board art may claim a corner.
      if (!occ.free(x - 3.6, y - 3.6, x + 3.6, y + 3.6)) continue;
      holes.push({ x, y, r: 1.6, ring: 3 });
      occ.take(x - 3.6, y - 3.6, x + 3.6, y + 3.6);
    }
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1]]) {
      const x = sx * (hw - inset - 6), y = sy * (hh - inset);
      if (occ.free(x - 1.6, y - 1.6, x + 1.6, y + 1.6)) {
        fiducials.push([x, y]);
        occ.take(x - 1.6, y - 1.6, x + 1.6, y + 1.6);
      }
    }
  }

  /** A part for a pin, at the free spot nearest it within reach, turned either way. */
  const nearPin = (pin: PlacedPin, s: Spec, rots: Part['rot'][] = [0, 1]): Part | null => {
    let host: Part | null = null;
    near(pin.x, pin.y, PIN_REACH, (x, y) => rots.some((r) => !!(host = put(s, x, y, r, null, { pinned: true }))), false);
    return host;
  };

  /** A pinned part and what goes with it. */
  const pinPart = (pin: PlacedPin): boolean => {
    const old = aged();
    const single = PINNED[pin.kind];
    if (single) return !!nearPin(pin, single.kind === 'coin' && old ? { ...single, size: [1] } : variant(single, old));
    switch (pin.kind) {
      case 'processor':
        // The largest that has room near the pin.
        for (const proc of PROCESSORS) {
          let s: Spec = old ? oldProcessor(proc.span) : { ...proc, size: [...proc.size] };
          spent(2);
          s.sink = sinksAt(pin.x, pin.y) && !old && proc.span >= 17;
          s = variant(s, old);
          const h = nearPin(pin, s, [0]);
          if (h) {
            dress(h, old, null);
            return true;
          }
        }
        return false;
      case 'zif': {
        // Mostly holding a chip; an empty one stands with its lever up.
        const h = nearPin(pin, { kind: 'zif', size: [40, rnd() < 0.7 ? 1 : 0], ...spent(2) });
        if (h) beside(h, passive(CAP), null, h.rot ? [1, 3] : [0, 2], 0.5);
        return !!h;
      }
      case 'battery': {
        const big = rnd() < 0.4;
        return !!(nearPin(pin, { kind: 'cell', size: [big ? 1 : 0] }) || (big && nearPin(pin, { kind: 'cell', size: [0] })));
      }
      case 'logicChip': {
        const h = nearPin(pin, old ? { kind: 'dip', size: [14], ...spent(1) } : { kind: 'gull', size: [...GULLS['SOIC-14']], ...spent(1) });
        if (h) beside(h, passive(CAP), null, h.rot ? [1, 3] : [0, 2], 0.5);
        return !!h;
      }
      case 'switcher': {
        const h = nearPin(pin, { kind: 'inductor', size: [6.6, 3.3] }, [0]);
        if (!h) return false;
        beside(h, rnd() < 0.5 ? { kind: 'gull', size: [...GULLS['SOIC-8']], ...spent(1) } : { kind: 'sot223', size: [], ...spent(1) }, null, [Math.floor(rnd() * 4), 0, 1, 2, 3], 1);
        beside(h, diode(old), null, [0, 1, 2, 3], 0.8);
        beside(h, old || era > 0.5 ? { kind: 'radial', size: [6.3, 12.1, 2.5] } : { kind: 'can', size: [6.3, 5.4] }, null, [0, 1, 2, 3], 0.8);
        for (let i = 0; i < 2; i++) beside(h, passive(CAP, '1206'), null, [0, 1, 2, 3], 0.5);
        return true;
      }
      case 'linear': {
        const h = nearPin(pin, variant({ kind: 'to220', size: [], ...spent(1), sink: sinksAt(pin.x, pin.y) }, old), [0, 1, 2, 3]);
        if (h) for (let i = 0; i < 2; i++) beside(h, passive(CAP, '1206'), null, [0, 1, 2, 3], 0.5);
        return !!h;
      }
      case 'electrolytic':
        return !!nearPin(pin, old || era > 0.5 ? { kind: 'radial', size: [8, 14.8, 5] } : { kind: 'can', size: [8, 7.6] });
      case 'crystal': {
        const h = nearPin(pin, old ? { kind: 'crystal', size: [11.4, 4.7, 3.6, 0] } : { kind: 'crystal', size: [3.2, 2.5, 0.8, 1] });
        if (h) {
          beside(h, passive(CAP), null, [0, 2, 1, 3], 0.4);
          beside(h, passive(CAP), null, [2, 0, 3, 1], 0.4);
        }
        return !!h;
      }
      case 'led': {
        const h = nearPin(pin, passive(LED));
        if (h) beside(h, passive(RES), null, h.rot ? [1, 3] : [0, 2], 0.5);
        return !!h;
      }
      case 'mic': {
        const h = nearPin(pin, { kind: 'mic', size: [] });
        if (h) beside(h, passive(CAP), null, h.rot ? [1, 3] : [0, 2], 0.5);
        return !!h;
      }
      case 'valve':
        return !!nearPin(pin, exotic('valves'), [0]);
      case 'nixies':
        return putRow(nixieRow(4), pin.x, pin.y, PIN_REACH, null, { pinned: true }, [4, 2, 1]) > 0;
      case 'coreMemory': {
        const s = exotic('coreMemory');
        return !!(nearPin(pin, s) || (s.size[0] > 8 && nearPin(pin, { ...s, size: [8] })));
      }
      case 'bareDie':
        return !!nearPin(pin, exotic('bareDies'), [0]);
      case 'dekatrons':
        return putRow(dekatronRow(3), pin.x, pin.y, PIN_REACH, null, { pinned: true }, [3, 2, 1]) > 0;
      case 'ferriteRod': {
        const s = exotic('ferriteRods');
        return !!(nearPin(pin, s) || (s.size[0] > 40 && nearPin(pin, { ...s, size: [40, 4] })));
      }
      default: {
        const type = EXOTIC_TYPE_IDS.find(t => EXOTIC_PINS[t] === pin.kind);
        return !!type && !!nearPin(pin, exotic(type), exoticTurns(type, true));
      }
    }
  };

  /** A connector on the board's edge nearest its pin, opening outwards, sliding along the edge to find room. */
  const pinEdge = (pin: PlacedPin): boolean => {
    const given = EDGE_PARTS[pin.kind];
    const s = given && sized(given, pin.x, pin.y, true);
    if (!edge || !pin.out || !s) return false;
    const [nx, ny] = pin.out;
    const rot = (nx === 1 ? 0 : ny === 1 ? 1 : nx === -1 ? 2 : 3) as Part['rot'];
    const [ax, ay] = [-ny, nx];
    const reach = nx ? hw : hh;
    const f0 = footprint(s.kind, s.size);
    const t0 = snap(pin.x * ax + pin.y * ay);
    for (let k = 0; k <= 2 * EDGE_TRIES; k++) {
      const c = t0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * GRID;
      if (s.kind === 'header') {
        // A pin header runs along the edge, a little in from it.
        const inward = reach - EDGE - f0.hw - 0.6;
        if (put(s, snap(nx * inward + ax * c), snap(ny * inward + ay * c), (rot % 2 ? 0 : 1) as Part['rot'], null, { pinned: true, fixed: true })) return true;
        continue;
      }
      const inward = reach + (FLUSH.has(s.kind) ? -0.5 : 1) - f0.hl;
      const placed = put(s, nx * inward + ax * c, ny * inward + ay * c, rot, null, { edge: true, pinned: true });
      if (placed) {
        placed.face = [nx, ny];
        return true;
      }
    }
    return false;
  };

  /** A mounting hole at the free spot nearest its pin, at least 4 mm in from the edge. */
  const pinHole = (pin: PlacedPin): boolean => {
    if (!edge) return false;
    return near(pin.x, pin.y, PIN_REACH, (x, y) => {
      if (Math.abs(x) > hw - 4 || Math.abs(y) > hh - 4 || !occ.free(x - 3.6, y - 3.6, x + 3.6, y + 3.6)) return false;
      holes.push({ x, y, r: 1.6, ring: 3 });
      occ.take(x - 3.6, y - 3.6, x + 3.6, y + 3.6);
      return true;
    }, false);
  };

  /** A pin's own stream of choices, from where it stands, so a pin changes nothing else the board chose. */
  const pinStream = (pin: PlacedPin) => sequence(set.seed * 7919 + Math.floor(hash(Math.round(pin.x * 100), Math.round(pin.y * 100), PIN_SALT) * 1e6));

  // Pins first, so what was asked for has the room it needs, each at the free spot nearest it.
  if (pins.length) {
    const main = rnd;
    for (const pin of pins) {
      const stage = PIN_KINDS[pin.kind].stage;
      if (stage !== 'part' && stage !== 'edge' && stage !== 'hole') continue;
      // Each pin draws its choices from a stream of its own.
      rnd = pinStream(pin);
      here(pin.x, pin.y);
      outcomes[pin.id] = stage === 'edge' ? pinEdge(pin) : stage === 'hole' ? pinHole(pin) : pinPart(pin);
    }
    rnd = main;
    era = set.era;
    density = set.density;
  }

  // With every size of part weighted out everywhere, the board carries only what was pinned.
  const weightPeak = (k: 'smallParts' | 'mediumParts' | 'largeParts') => (masks ? masks.peak(k) : set[k]);
  if (weightPeak('smallParts') === 0 && weightPeak('mediumParts') === 0 && weightPeak('largeParts') === 0)
    return { parts, pads, holes, fiducials, assemblies: [] };

  // Exotic parts, for each type switched on: a few in the blocks that suit them, darkest first,
  // spread apart, each type from a stream of its own so one type moves nothing another chose.
  if (set.exotics.length) {
    const main = rnd;
    const area = 4 * hw * hh;
    for (const t of set.exotics) {
      const plan0 = EXOTIC_PLACES[t];
      // A rule makes a type more or less common: how many it puts down, and where (`rules.refuses`).
      const likely = rules ? rules.peak(t) : 1;
      if (likely <= 0) continue;
      rnd = sequence(set.seed * 7919 + EXOTIC_SALT + EXOTIC_TYPE_IDS.indexOf(t) * 101);
      const want = Math.max(1, Math.min(Math.round(plan0.most * Math.max(1, likely)), Math.round((area / plan0.per) * (0.5 + 0.5 * set.density) * likely)));
      const mask = zoneMask(plan0.zones);
      const sites: { x: number; y: number; v: number }[] = [];
      for (let c = 0; c < plan.W * plan.H; c++) {
        if (!inZones(mask, plan.zone[c])) continue;
        sites.push({ x: plan.x0 + ((c % plan.W) + 0.5) * plan.cell, y: plan.y0 + (Math.floor(c / plan.W) + 0.5) * plan.cell, v: plan.fill[c] + rnd() * 0.35 });
      }
      sites.sort((a, b) => b.v - a.v);
      const done: [number, number][] = [];
      let tries = 0;
      for (const site of sites) {
        if (done.length >= want || tries >= Math.max(24, want * 3)) break;
        if (done.some(([x, y]) => Math.hypot(x - site.x, y - site.y) < plan0.apart)) continue;
        tries++;
        here(site.x, site.y);
        const opts: PutOptions = { need: 0.5 };
        let placed = false;
        if (t === 'nixies') {
          const six = rnd() < 0.3;
          placed = putRow(nixieRow(six ? 6 : 4), site.x, site.y, 6, plan0.zones, opts, six ? [6, 4] : [4]) > 0;
        }
        else if (t === 'valves') {
          const s = exotic(t);
          placed = putRow([s, s, s].slice(0, 1 + Math.floor(rnd() * 3)), site.x, site.y, 6, plan0.zones, opts) > 0;
        } else if (t === 'dekatrons') {
          const n = 2 + Math.floor(rnd() * 3);
          placed = putRow(dekatronRow(n), site.x, site.y, 6, plan0.zones, opts, n > 2 ? [n, 2] : [2]) > 0;
        } else if (t === 'relays') {
          const s = exotic(t), n = 1 + Math.floor(rnd() * 4);
          placed = putRow(Array.from({ length: n }, () => s), site.x, site.y, 6, plan0.zones, opts, undefined, relayTurn()) > 0;
        } else {
          const s = exotic(t);
          const rots = exoticTurns(t, false);
          near(site.x, site.y, 6, (x, y) => rots.some((r) => (placed = !!put(s, x, y, r, plan0.zones, opts))));
        }
        if (placed) done.push([site.x, site.y]);
      }
    }
    rnd = main;
    era = set.era;
    density = set.density;
  }

  const makeAssemblies = () => guidance
    ? assemble(
        plan,
        guidance.cam,
        set,
        guidance.flow,
        guidance.target,
        (x0, y0, x1, y1) => x0 >= -hw + EDGE && y0 >= -hh + EDGE && x1 <= hw - EDGE && y1 <= hh - EDGE && occ.free(x0, y0, x1, y1),
        (x0, y0, x1, y1) => occ.take(x0, y0, x1, y1),
        (s) => addPart(parts, pads, s, s.x, s.y, s.rot, set.seed, fillAt(s.x, s.y)),
        parts,
        pads,
        guidance.measure ? (groups) => guidance.measure!({ parts, pads, holes, fiducials, assemblies: groups }) : undefined,
        rules,
        guidance.strips ? { masks, paperClear: guidance.paperClear, art, report: guidance.bankReport } : undefined
      )
    : [];
  const assemblies = guidance?.strips ? [] : makeAssemblies();

  /**
   * Put a sub-circuit down as one unit at (x, y) turned `rot`: each of its parts where the recipe
   * puts it, fitting as `fits` asks on `allowed` zones and turned as its rule allows, and the copper
   * between them clear of everything else. The copper is reserved with the parts and handed to the
   * router as an assembly, which it lays before anything else. The first part may be a connector
   * standing over the board's edge (`edged`). Returns the parts, or null and nothing put down.
   */
  const putUnit = (recipe: Recipe, x: number, y: number, rot: Part['rot'], allowed: number[] | null, need: number, edged = false): Part[] | null => {
    const [u, v, a, b] = axes(rot);
    const tx = (i: number, j: number) => x + u * i + a * j, ty = (i: number, j: number) => y + v * i + b * j;
    const outer = anchor;
    // A rule's likelihood for each part is drawn once for the whole unit, where it stands.
    anchor = [x, y];
    try {
      const found: Probe[] = [];
      for (const [k, site] of recipe.sites.entries()) {
        const s: Spec = { kind: site.kind, size: site.size };
        const px = tx(site.x, site.y), py = ty(site.x, site.y), rr = ((site.rot + rot) % 4) as Part['rot'];
        const edgeHere = edged && k === 0;
        if (!edgeHere && turned(s, rr, px, py) !== rr) return null;
        const f = fits(s, px, py, rr, edgeHere ? null : allowed, edgeHere ? { edge: true } : { need });
        if (!f) return null;
        const [cx, cy] = rr % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
        if (found.some((o) => {
          const [ox, oy] = o.rot % 2 ? [o.f.hw, o.f.hl] : [o.f.hl, o.f.hw];
          return Math.abs(o.x - px) < ox + cx + 0.25 && Math.abs(o.y - py) < oy + cy + 0.25;
        })) return null;
        found.push({ s, x: px, y: py, rot: rr, f, along: null });
      }
      // The copper, and the ground it needs, clear of what is already on the board.
      const corridors: [number, number, number, number][] = [];
      const connections: Wire[] = recipe.wires.map((w) => {
        const pts: number[] = [];
        for (let i = 0; i < w.pts.length; i += 2) pts.push(tx(w.pts[i], w.pts[i + 1]), ty(w.pts[i], w.pts[i + 1]));
        return { ...w, pts };
      });
      for (const { pts, width } of connections)
        for (let j = 2; j < pts.length; j += 2) {
          const dx = pts[j] - pts[j - 2], dy = pts[j + 1] - pts[j - 1];
          const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.5)), r = width / 2 + 0.45;
          for (let i = 0; i <= n; i++) {
            const px = pts[j - 2] + (dx * i) / n, py = pts[j - 1] + (dy * i) / n;
            if (Math.abs(px) > hw - EDGE || Math.abs(py) > hh - EDGE || !occ.free(px - r, py - r, px + r, py + r)) return null;
            corridors.push([px - r, py - r, px + r, py + r]);
          }
        }
      const first = parts.length;
      const placed = found.map(commit);
      for (const box of corridors) occ.take(...box);
      assemblies.push(bindRecipe(recipe, connections, placed, pads, first, rot));
      return placed;
    } finally {
      anchor = outer;
    }
  };
  /** Whether a site at (x, y) takes a sub-circuit, as Sub-circuits asks, `share` of them at its full; drawn from a hash, never `rnd`. */
  const unitHere = (x: number, y: number, share: number, salt = 0): boolean =>
    subCircuits > 0 && (masks ? masks.at('routing', x, y) : set.routing) > 0 && hash(Math.round(x * 10), Math.round(y * 10), seedAt(x, y), UNIT_SALT, salt) < subCircuits * share;
  /** A second draw for a sub-circuit at (x, y), in [0, 1). */
  const unitDraw = (x: number, y: number, salt: number): number => hash(Math.round(x * 10), Math.round(y * 10), seedAt(x, y), UNIT_SALT + 1, salt);

  // Connectors along the edges where the block behind them is busy, as many as Connectors asks,
  // on the edges it allows.
  const plugs = set.connectors ?? 1;
  if (edge && plugs > 0) {
    const edges: { rot: Part['rot']; along: [number, number]; normal: [number, number]; half: number; reach: number }[] = [
      { rot: 0, along: [0, 1], normal: [1, 0], half: hh, reach: hw },
      { rot: 1, along: [-1, 0], normal: [0, 1], half: hw, reach: hh },
      { rot: 2, along: [0, -1], normal: [-1, 0], half: hh, reach: hw },
      { rot: 3, along: [1, 0], normal: [0, -1], half: hw, reach: hh },
    ];
    for (const e of edges) {
      if (set.connectorEdges && !set.connectorEdges.includes(sideOf(e.normal))) continue;
      own(set.seed, e.rot, EDGE_SALT);
      let t = -e.half + 8 + rnd() * 6;
      while (t < e.half - 8) {
        const bx = e.normal[0] * (e.reach - 5) + e.along[0] * t, by = e.normal[1] * (e.reach - 5) + e.along[1] * t;
        here(bx, by);
        const z = zoneAt(bx, by);
        const f = fillAt(bx, by);
        // Where the block behind is busy, but not where the image is darkest: a connector's shell is light.
        // Above 1×, Connectors lets a share of the quieter blocks behind an edge carry them too.
        const busy = (z >= LOGIC || (z === PASSIVES && f > 0.5 / Math.max(1, plugs)) || (plugs > 1 && z >= POUR && rnd() < plugs - 1)) && f < 0.8;
        if (!busy || rnd() > (0.55 + 0.25 * density) * plugs) {
          t += 4 / Math.max(1, plugs);
          continue;
        }
        const pick = rnd();
        const options: Spec[] = z === POWER
          ? [{ kind: 'jack', size: [] }, { kind: 'terminal', size: [2 + Math.floor(pick * 2)] }]
          : z === CORE
            ? [{ kind: 'rj45', size: [] }, { kind: 'usba', size: [] }, { kind: 'usbc', size: [] }, { kind: 'sdslot', size: [] }]
            : [{ kind: 'usbc', size: [] }, { kind: 'jst', size: [2 + Math.floor(pick * 5)] }, { kind: 'header', size: [4 + Math.floor(pick * 7), 1] }];
        if (z !== POWER && pick < 1 - era) options.push({ kind: 'ffc', size: [] });
        if (z !== POWER && z !== CORE) options.push({ kind: 'tact-ra', size: [] });
        const s = sized(variant(options[Math.floor(rnd() * options.length)]), bx, by);
        if (!s) {
          t += 3;
          continue;
        }
        const f0 = footprint(s.kind, s.size);
        let placed: Part | null = null;
        if (s.kind === 'header') {
          // A pin header runs along the edge, a little in from it.
          const rot = (e.rot % 2 ? 0 : 1) as Part['rot'];
          const along = f0.hl + 0.2;
          const c = t + along;
          const inward = e.reach - EDGE - f0.hw - 0.6;
          placed = put(s, snap(e.normal[0] * inward + e.along[0] * c), snap(e.normal[1] * inward + e.along[1] * c), rot, null, { fixed: true });
          if (placed) t = c + along + 3 / Math.max(1, plugs);
        } else {
          // Connectors stand out over the edge by a millimetre, their openings facing out.
          const overhang = s.kind === 'sdslot' || s.kind === 'terminal' || s.kind === 'jst' || s.kind === 'ffc' ? -0.5 : 1;
          // As Sub-circuits asks, a USB or wire-to-board socket comes with its protection, wired.
          const unit = (s.kind === 'usbc' || s.kind === 'jst') && unitHere(e.normal[0] * e.reach + e.along[0] * t, e.normal[1] * e.reach + e.along[1] * t, 1, 3 + e.rot)
            ? s.kind === 'usbc' ? usbInput(chip) : socketInput(s.size[0], chip)
            : null;
          if (unit) {
            const f1 = footprint(unit.sites[0].kind, unit.sites[0].size);
            const inward = e.reach + overhang - f1.hl, c = t + f1.hw;
            placed = putUnit(unit, e.normal[0] * inward + e.along[0] * c, e.normal[1] * inward + e.along[1] * c, e.rot, null, 0, true)?.[0] ?? null;
          }
          const inward = e.reach + overhang - f0.hl;
          const c = t + f0.hw;
          placed ??= put(s, e.normal[0] * inward + e.along[0] * c, e.normal[1] * inward + e.along[1] * c, e.rot, null, { edge: true });
          if (placed) {
            placed.face = e.normal;
            t = c + f0.hw + 3 / Math.max(1, plugs);
          }
        }
        if (!placed) t += 3;
      }
    }
  }

  // Connected patches of a zone, biggest first, with their cells' centres.
  const patches = (zone: number) => {
    const { W, H } = plan;
    const seen = new Uint8Array(W * H);
    const out: { cells: number[]; x: number; y: number; dark: number }[] = [];
    for (let k = 0; k < W * H; k++) {
      if (seen[k] || plan.zone[k] !== zone) continue;
      const cells = [k];
      seen[k] = 1;
      for (let h = 0; h < cells.length; h++) {
        const c = cells[h], i = c % W, j = (c - i) / W;
        for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
          if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
          const q = jj * W + ii;
          if (!seen[q] && plan.zone[q] === zone) {
            seen[q] = 1;
            cells.push(q);
          }
        }
      }
      // Centred on its darkest part, where the biggest part should stand.
      let sx = 0, sy = 0, sw = 0, dark = 0;
      for (const c of cells) {
        const w = 0.3 + plan.fill[c];
        sx += (plan.x0 + ((c % W) + 0.5) * plan.cell) * w;
        sy += (plan.y0 + (Math.floor(c / W) + 0.5) * plan.cell) * w;
        sw += w;
        dark += plan.fill[c] / cells.length;
      }
      out.push({ cells, x: sx / sw, y: sy / sw, dark });
    }
    return out.sort((a, b) => b.cells.length - a.cells.length);
  };

  // Processors: the biggest package each patch has room for, ringed by decoupling, with a crystal.
  const coreZones = [CORE, POWER, LOGIC];
  for (const patch of patches(CORE)) {
    here(patch.x, patch.y);
    own(seedAt(patch.x, patch.y), patch.cells[0], CORE, PATCH_SALT);
    let placedHere = 0;
    const area = patch.cells.length * plan.cell * plan.cell;
    for (const proc of PROCESSORS) {
      if (proc.span * proc.span > area * 1.1 || placedHere >= 3) continue;
      const old = aged(0.8);
      let s: Spec = old ? oldProcessor(proc.span) : { ...proc, size: [...proc.size] };
      spent(2);
      s.sink = sinksAt(patch.x, patch.y) && !old && proc.span >= 17 && patch.dark > 0.45 - density * 0.1;
      s = variant(s, old);
      let host: Part | null = null;
      near(patch.x, patch.y, Math.sqrt(area) * 0.6, (x, y) => !!(host = put(s, x, y, (old ? (rnd() < 0.5 ? 0 : 1) : 0) as Part['rot'], [CORE], { need: 0.75 })));
      if (!host) continue;
      placedHere++;
      dress(host, old, coreZones);
      if (proc.span > 15) break;
    }
  }

  // Power: regulators with their inductors and capacitors, or banks of capacitors.
  for (const patch of patches(POWER)) {
    own(seedAt(patch.x, patch.y), patch.cells[0], POWER, PATCH_SALT);
    const area = patch.cells.length * plan.cell * plan.cell;
    const tries = Math.max(1, Math.round((area / 120) * (0.4 + patch.dark)));
    for (let n = 0; n < tries * 3; n++) {
      // Start at the darkest free spot.
      let best = -1, bestFill = -1;
      for (const c of patch.cells) {
        const v = plan.fill[c] + rnd() * 0.25;
        if (v > bestFill) {
          const x = plan.x0 + ((c % plan.W) + 0.5) * plan.cell, y = plan.y0 + (Math.floor(c / plan.W) + 0.5) * plan.cell;
          if (occ.free(x - 2, y - 2, x + 2, y + 2)) [best, bestFill] = [c, v];
        }
      }
      if (best < 0) break;
      const x = plan.x0 + ((best % plan.W) + 0.5) * plan.cell, y = plan.y0 + (Math.floor(best / plan.W) + 0.5) * plan.cell;
      here(x, y);
      const f = plan.fill[best];
      const big = f > 0.5 - 0.2 * sizeTone;
      const old = aged();
      const kind = rnd();
      let host: Part | null = null;
      if (kind < 0.45) {
        // A switching regulator: inductor, chip, diode and capacitors.
        const S = big ? (rnd() < 0.5 ? 12 : 10) : rnd() < 0.5 ? 6.6 : 5;
        const coil: Spec = !old && kind < 0.16 ? { kind: 'drum-inductor', size: [] } : { kind: 'inductor', size: [S, S * (big ? 0.55 : 0.5)] };
        near(x, y, 6, (px, py) => !!(host = put(coil, px, py, 0, [POWER, CORE], { need: 0.5 })));
        if (!host) continue;
        beside(host, rnd() < 0.5 ? { kind: 'gull', size: [...GULLS['SOIC-8']], ...spent(1) } : { kind: 'sot223', size: [], ...spent(1) }, [POWER, LOGIC, PASSIVES, CORE], [Math.floor(rnd() * 4), 0, 1, 2, 3], 1);
        beside(host, diode(old), [POWER, LOGIC, PASSIVES, CORE], [0, 1, 2, 3], 0.8);
      } else if (kind < 0.75) {
        // A linear regulator, standing with a heat sink on older or hotter boards.
        const tall = old || (big && rnd() < 0.5);
        const s: Spec = tall ? variant({ kind: 'to220', size: [], ...spent(1), sink: sinksAt(x, y) && f > 0.6 }, old) : { kind: 'dpak', size: [], ...spent(1), sink: false };
        near(x, y, 6, (px, py) => !!(host = put(s, px, py, Math.floor(rnd() * 4) as Part['rot'], [POWER, CORE], { need: 0.5 })));
        if (!host) continue;
      } else if (old && kind >= 0.9) {
        // A battery holder with its cell, an 18650 where the block is dark and there is room.
        const s: Spec = { kind: 'cell', size: [big && rnd() < 0.5 ? 1 : 0] };
        const rot = (rnd() < 0.5 ? 0 : 1) as Part['rot'];
        near(x, y, 8, (px, py) => !!(host = put(s, px, py, rot, [POWER, CORE], { need: 0.5 })));
        if (!host) continue;
      }
      // Bulk capacitors beside it, or a bank of them on their own.
      const D = big ? (rnd() < 0.5 ? 10 : 8) : rnd() < 0.5 ? 6.3 : 5;
      const bulk: Spec = old || era > 0.5 ? { kind: 'radial', size: [D, D * 1.6 + 2, D > 6 ? 5 : 2.5] }
        : host && D === 5 ? { kind: 'tantalum', size: [] } : { kind: 'can', size: [D, D > 6 ? D * 0.95 : 5.4] };
      const count = host ? 1 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 3);
      let prev: Part | null = host;
      for (let i = 0; i < count; i++) {
        if (prev) prev = beside(prev, bulk, [POWER, CORE, LOGIC], [0, 1, 2, 3], 0.8) ?? prev;
        else near(x, y, 6, (px, py) => !!(prev = put(bulk, px, py, 0, [POWER], { need: 0.5 })));
      }
      if (host) for (let i = 0; i < 2; i++) beside(host, passive(CAP, '1206'), [POWER, LOGIC, PASSIVES, CORE], [0, 1, 2, 3], 0.5);
    }
  }

  // Where the board runs past the sheet its edges don't show, so its connectors stand inside it, as on
  // a board that plugs into another: flat-flex sockets, board-to-board headers and wire-to-board
  // sockets, on lighter ground in the busier blocks, spread apart, as many as Connectors asks.
  if (!edge && plugs > 0) {
    let seen = 0;
    for (let c = 0; c < plan.W * plan.H; c++) seen += plan.weight[c];
    const want = Math.round(INNER_PER * plugs * Math.sqrt((seen * plan.cell * plan.cell) / 1e4));
    const mask = zoneMask([LOGIC, CORE, PASSIVES]);
    const sites: { x: number; y: number; v: number }[] = [];
    for (let c = 0; c < plan.W * plan.H; c++) {
      const f = plan.fill[c];
      if (!inZones(mask, plan.zone[c]) || plan.weight[c] < 0.5 || f < 0.2 || f > 0.8) continue;
      sites.push({ x: plan.x0 + ((c % plan.W) + 0.5) * plan.cell, y: plan.y0 + (Math.floor(c / plan.W) + 0.5) * plan.cell, v: hash(c, set.seed, INNER_SALT) });
    }
    sites.sort((a, b) => a.v - b.v);
    const done: [number, number][] = [];
    let tries = 0;
    for (const site of sites) {
      if (done.length >= want || tries >= want * 4) break;
      if (done.some(([x, y]) => Math.hypot(x - site.x, y - site.y) < INNER_APART)) continue;
      tries++;
      here(site.x, site.y);
      own(seedAt(site.x, site.y), Math.round(site.x * 10), Math.round(site.y * 10), INNER_SALT);
      const r = rnd(), old = aged();
      const s: Spec = !old && r < 0.4 ? { kind: 'ffc', size: [] } : r < 0.75 ? variant({ kind: 'header', size: [6 + 2 * Math.floor(rnd() * 8), 2] }, old) : { kind: 'jst', size: [2 + Math.floor(rnd() * 5)] };
      const rot = Math.floor(rnd() * 4) as Part['rot'];
      // As Sub-circuits asks, a wire-to-board socket comes with its protection, wired.
      if (s.kind === 'jst' && unitHere(site.x, site.y, 1, 7)) {
        let unit: Part[] | null = null;
        near(site.x, site.y, 6, (x, y) => !!(unit = putUnit(socketInput(s.size[0], chip), x, y, rot, [LOGIC, CORE, PASSIVES], 0.6)), false);
        if (unit) {
          done.push([site.x, site.y]);
          continue;
        }
      }
      let host: Part | null = null;
      near(site.x, site.y, 6, (x, y) => !!(host = put(s, x, y, rot, [LOGIC, CORE, PASSIVES], { need: 0.6 })));
      if (!host) continue;
      done.push([site.x, site.y]);
      // A socket's protection: a small ESD array beside it, now and then a series resistor or two.
      if (s.kind !== 'header' && rnd() < 0.6) beside(host, { kind: 'sot', size: [6] }, [LOGIC, CORE, PASSIVES], [0, 1, 2, 3], 0.8);
      if (rnd() < 0.4) for (let i = 0; i < 2; i++) beside(host, passive(RES), [LOGIC, CORE, PASSIVES], [0, 1, 2, 3], 0.5);
    }
  }

  // The few parts a board carries only so many of, counted as the fillers put them down.
  let pictured = 0;
  for (let c = 0; c < plan.W * plan.H; c++) pictured += plan.weight[c];
  const fewScale = Math.sqrt((pictured * plan.cell * plan.cell) / 1e4);
  const fewCount = new Map<string, number>();
  /** Whether the board has room for another of a kind it carries only a few of. */
  const roomFor = (kind: string) => {
    const r = FEW[kind];
    return !r || (fewCount.get(r.group) ?? 0) < (r.one ? 1 : Math.max(1, Math.round(r.most * fewScale)));
  };
  /** Count a part put down, if it is one of the few. */
  const counted = (p: Part | null): Part | null => {
    const r = p && FEW[p.kind];
    if (r) fewCount.set(r.group, (fewCount.get(r.group) ?? 0) + 1);
    return p;
  };
  // Lone small parts the fillers put down, which tuning may take away again.
  const fillers = new Set<Part>();
  const filler = (p: Part | null) => {
    if (p) fillers.add(p);
    return p;
  };
  /** Put one of the few down where the board still has room for it. */
  const few = (s: Spec, x: number, y: number, rot: Part['rot'], allowed: number[]): Part | null => (roomFor(s.kind) ? counted(put(s, x, y, rot, allowed)) : null);
  /**
   * The share of a filler's sites kept at a fill: fuller where the picture is darker, each step
   * darker still adding parts, and Density bending that curve rather than lifting it, so that even
   * at its densest the darkest ground gains on the merely dark.
   */
  const keepAt = (f: number) => {
    const lo = 0.12 * 2 ** density;
    return lo + (1 - lo) * f ** (2 ** -density);
  };
  /**
   * How likely a filler takes the next size up: once a site is kept whatever, darker ground asks
   * for bigger parts, with darker tops. Arrays on their own size's pitch take half as many.
   */
  const upAt = (f: number) => Math.max(0, Math.min(1, (f - 0.5 + 0.2 * sizeTone) * 1.2 * (1 + 1.5 * sizeTone)));
  const UP: Record<string, ChipSize> = { '0402': '0603', '0603': '0805', '0805': '1206' };
  /** An index into a list ordered by size, drawn from `rnd`: evenly, or towards its end the darker the ground, and with Size follows tone towards its start the paler. */
  const bySize = (n: number, f: number) => Math.min(n - 1, Math.floor(rnd() ** ((1 + 4 * sizeTone * Math.max(0, 0.5 - f)) / (1 + 2 * upAt(f))) * n));
  const DOWN: Record<string, ChipSize> = { '0603': '0402', '0805': '0603' };
  /** With Size follows tone, a passive on pale ground a size down; it draws from `rnd` only then. */
  const paler = (size: ChipSize, f: number): ChipSize => (sizeTone > 0 && f < 0.5 && size === chip && DOWN[size] && rnd() < sizeTone * (1 - 2 * f) ? DOWN[size] : size);

  const align = set.alignment ?? 0;
  /** The turn a whole block takes: its own, or with Alignment near Tidy the board's, which reads across the sheet. */
  const patchTurn = (b: number, seed: number): Part['rot'] => (hash(b, seed, ALIGN_SALT + 1) < Math.max(0, -2 * align - 1) ? readingTurn() : hash(b, seed, ALIGN_SALT) < 0.5 ? 0 : 1);
  /**
   * With Alignment towards Follow the image, the turn that lays a part's length along the picture's
   * lines at a site, for a share of sites that grows with the dial and how clear the lines are
   * there; null where the site keeps its block's turn.
   */
  const lineTurn = (x: number, y: number, salt: number): Part['rot'] | null => {
    const c = cellAt(plan, x, y);
    if (align <= 0 || !lines || c < 0 || hash(Math.round(x * 10), Math.round(y * 10), seedAt(x, y), salt, ALIGN_SALT) >= align * Math.min(1, 2 * lines.strength[c])) return null;
    return Math.abs(lines.dx[c]) >= Math.abs(lines.dy[c]) ? 0 : 1;
  };
  /**
   * Blocks turn as a whole: the plan cell decides which way a filler's rows run, a tile of 6 × 6
   * cells at a time. Alignment towards Tidy gives tiles their block's turn instead, and at its end
   * the board's; towards Follow the image it turns a site along the picture's lines (`lineTurn`).
   * Chips take this turn; passives in rows a quarter on from it (`passiveTurn`).
   */
  const blockTurn = (x: number, y: number, salt: number): Part['rot'] => {
    const c = cellAt(plan, x, y);
    const block = Math.floor((c % plan.W) / 6) * 977 + Math.floor(c / plan.W / 6);
    const seed = seedAt(x, y);
    const mine: Part['rot'] = hash(block, seed, salt + 1) < 0.5 ? 0 : 1;
    if (align === 0 || c < 0) return mine;
    if (align < 0) return hash(block, seed, ALIGN_SALT + 2) < Math.min(1, -2 * align) ? patchTurn(patchOf[c], seed) : mine;
    return lineTurn(x, y, salt) ?? mine;
  };
  /** A passive's turn in a row: a quarter on from the chips', or along the picture's lines where the site follows them. */
  const passiveTurn = (x: number, y: number, salt: number, rot: Part['rot']): Part['rot'] => lineTurn(x, y, salt) ?? (((rot + 1) % 2) as Part['rot']);
  const repetition = set.repetition ?? 0;
  /** The block a site repeats one part over, by its first cell, or −1: a share of logic and passive blocks, as Repetition asks. */
  const repeats = (c: number, seed: number): number => (repetition > 0 && c >= 0 && (plan.zone[c] === LOGIC || plan.zone[c] === PASSIVES) && hash(patchOf[c], seed, REPEAT_SALT) < repetition ? patchOf[c] : -1);

  /** Plan cells of strip ground no further than `half` board mm from its edge: the strokes corridor lanes follow, not broad dark ground. */
  const narrowStrips = (strip: (x: number, y: number) => boolean, half: number): Uint8Array => {
    const { W, H } = plan;
    const far = new Int32Array(W * H).fill(-1);
    const queue: number[] = [];
    for (let c = 0; c < W * H; c++)
      if (!strip(plan.x0 + ((c % W) + 0.5) * plan.cell, plan.y0 + (Math.floor(c / W) + 0.5) * plan.cell)) {
        far[c] = 0;
        queue.push(c);
      }
    // Steps in from the nearest ground off the strip.
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h], i = c % W, j = (c - i) / W;
      for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (ii < 0 || jj < 0 || ii >= W || jj >= H || far[jj * W + ii] >= 0) continue;
        far[jj * W + ii] = far[c] + 1;
        queue.push(jj * W + ii);
      }
    }
    const most = Math.max(1, Math.ceil(half / plan.cell));
    return Uint8Array.from(far, (d) => (d > 0 && d <= most ? 1 : 0));
  };
  /** Take parts away, closing up the board's lists, numbering what refers to them again and giving back their ground. */
  const drop = (gone: Set<Part>) => {
    const index = new Map(parts.map((p, i) => [p, i]));
    const left = parts.filter((p) => !gone.has(p));
    const moved = new Map(left.map((p, i) => [index.get(p)!, i]));
    const kept: Pad[] = [];
    const padMoved = new Map<number, number>();
    left.forEach((p, i) => {
      p.pads = p.pads.map((k) => {
        pads[k].part = i;
        padMoved.set(k, kept.length);
        kept.push(pads[k]);
        return kept.length - 1;
      });
    });
    for (const g of assemblies) {
      g.parts = g.parts.map((i) => moved.get(i)!);
      g.ports = g.ports.map((k) => padMoved.get(k)!);
      for (const c of g.connections) [c.from, c.to] = [padMoved.get(c.from)!, padMoved.get(c.to)!];
    }
    for (const p of gone) occ.release(p.x - p.cx, p.y - p.cy, p.x + p.cx, p.y + p.cy);
    parts.splice(0, parts.length, ...left);
    pads.splice(0, pads.length, ...kept);
    const turns = guidance?.stripTurns;
    if (turns) turns.splice(0, turns.length, ...turns.filter((i) => moved.has(i)).map((i) => moved.get(i)!));
  };
  /**
   * Draw the board as placed and match its tone to the picture's, as the pour is tuned but with
   * parts: lone fillers are taken away where it came out too dark, and small parts added where it
   * came out too light and has no pour, the most missing first, a few to each plan cell in turn.
   * It is drawn without copper here, which darkens it later, so only a clear miss counts.
   */
  const tuneFillers = ({ cam, target: t, measure }: PartTuning) => {
    const want = wantedTone(t);
    const missAt = (drawn: Float32Array, x: number, y: number) => {
      const i = Math.floor((cam.sx(x, y) - t.x0) / TARGET_CELL), j = Math.floor((cam.sy(x, y, 0) - t.y0) / TARGET_CELL);
      return i < 0 || j < 0 || i >= t.W || j >= t.H || t.weight[j * t.W + i] <= 0 ? 0 : drawn[j * t.W + i] - want[j * t.W + i];
    };
    const step = GRID * Math.max(1, Math.round(2 / (GRID * cam.s)));
    const zones = [POUR, TRACES, PASSIVES, LOGIC, CORE, POWER];
    const lanes = onStrip ? narrowStrips(onStrip, LANE_WIDTH / 2 / cam.s) : null;
    const mask = zoneMask(zones);
    const main = rnd, mainVary = vary;
    for (let pass = 0; pass < PART_PASSES; pass++) {
      const drawn = measure({ parts, pads, holes, fiducials, assemblies });
      // Too dark: lone fillers go, the more surely the more it missed.
      const gone = new Set<Part>();
      for (const p of fillers) {
        const miss = -missAt(drawn, p.x, p.y) - PART_MISS;
        if (miss > 0 && hash(Math.round(p.x * 10), Math.round(p.y * 10), seedAt(p.x, p.y), TUNE_SALT, pass) < miss / 0.3) gone.add(p);
      }
      if (gone.size) {
        drop(gone);
        for (const p of gone) fillers.delete(p);
      }
      // Too light: small parts where it missed most, a few to each plan cell in turn.
      const spots: { x: number; y: number; miss: number }[] = [];
      for (let y = snap(-hh) + step / 2; y < hh; y += step)
        for (let x = snap(-hw) + step / 2; x < hw; x += step) {
          // Where the pour is on, it is tuned to the picture afterwards, finer than parts can be; narrow
          // strip ground is left open for the lanes the router runs along it between chips.
          if (!inZones(mask, zoneAt(x, y)) || (masks ? masks.on('pour', x, y) : set.pour) || lanes?.[cellAt(plan, x, y)]) continue;
          const miss = missAt(drawn, x, y);
          if (miss > PART_MISS) spots.push({ x: snap(x), y: snap(y), miss: miss + 0.05 * hash(Math.round(x * 10), Math.round(y * 10), seedAt(x, y), TUNE_SALT) });
        }
      spots.sort((a, b) => b.miss - a.miss);
      const visits = new Map<number, number>();
      for (const s of spots) {
        const c = cellAt(plan, s.x, s.y);
        const n = visits.get(c) ?? 0;
        visits.set(c, n + 1);
        s.miss -= 0.1 * n;
      }
      spots.sort((a, b) => b.miss - a.miss);
      // Likeness sets how many of the spots that missed are filled in a pass.
      let budget = Math.ceil(spots.length * (0.35 + 0.65 * set.likeness));
      const before = budget;
      for (const { x, y, miss } of spots) {
        if (budget <= 0) break;
        if (!occ.free(x - 0.6, y - 0.6, x + 0.6, y + 0.6)) continue;
        here(x, y);
        own(seedAt(x, y), Math.round(x * 10), Math.round(y * 10), TUNE_SALT, pass);
        const f = fillAt(x, y), z = zoneAt(x, y);
        // Where it missed most and chips belong, a small chip; else a passive, the bigger the darker.
        const s: Spec = miss > 0.3 && z >= LOGIC && rnd() < 0.5
          ? { kind: 'sot', size: [[3, 5, 6][Math.floor(rnd() * 3)]] }
          : passive(rnd() < 0.5 ? RES : CAP, rnd() < upAt(Math.max(f, miss)) ? UP[chip] : chip);
        const rot = passiveTurn(x, y, 5203, blockTurn(x, y, 5203));
        filling = true;
        const p = put(s, x, y, rot, zones);
        filling = false;
        if (p) {
          budget--;
          if (s.kind !== 'sot') fillers.add(p);
        }
      }
      // Nothing moved: drawing it again would find the same.
      if (!gone.size && budget === before) break;
    }
    rnd = main;
    vary = mainVary;
  };

  // Logic: small chips in rows, each with a decoupling capacitor at its end; smallest first.
  const LOGIC_PARTS: Gull[] = ['SOIC-8', 'TSSOP-14', 'TSSOP-20', 'SOIC-14', 'SOIC-16', 'SSOP-28'];
  /**
   * Sites on a grid over `zones`, Spacing times the pitch given, each kept by how dark its ground
   * is and filled by `make`. In a block that repeats one part (`rep`, its first cell, else −1) the
   * sites kept form a regular array by the block's mean fill, all turned the block's way. `make`
   * gets the turn for chips and `prot`, the turn for passives in a row.
   */
  const rows = (zones: number[], pitchX0: number, pitchY0: number, salt: number, make: (x: number, y: number, rot: Part['rot'], fill: number, rep: number, prot: Part['rot']) => void) => {
    const mask = zoneMask(zones);
    const pitchX = pitchX0 * spacing, pitchY = pitchY0 * spacing;
    const sites: { x: number; y: number; f: number; at: number; rep: number; seed: number }[] = [];
    let row = 0;
    for (let y = -hh + pitchY / 2; y < hh; y += pitchY, row++) {
      let col = 0;
      for (let x = -hw + pitchX / 2; x < hw; x += pitchX, col++) {
        if (!inZones(mask, zoneAt(x, y))) continue;
        here(x, y);
        const f = fillAt(x, y);
        const i = Math.round(x * 10), j = Math.round(y * 10);
        const seed = seedAt(x, y);
        const rep = repeats(cellAt(plan, x, y), seed);
        if (rep >= 0 ? (BAYER[(row & 3) * 4 + (col & 3)] + 0.5) / 16 > keepAt(patchFill.get(rep)!) : hash(i, j, seed, salt) > keepAt(f)) continue;
        sites.push({ x, y, f, at: hash(i, j, seed, salt, ORDER_SALT), rep, seed });
      }
    }
    // Visited in an order of their own, so the few parts a board has only so many of fall anywhere on it.
    sites.sort((a, b) => a.at - b.at);
    const main = rnd, mainVary = vary;
    for (const { x, y, f, rep, seed } of sites) {
      here(x, y);
      // Each site draws its choices from streams of its own; in a repeating block, the block's.
      if (rep >= 0) own(seed, rep, salt, REPEAT_SALT);
      else own(seed, Math.round(x * 10), Math.round(y * 10), salt, SITE_SALT);
      filling = true;
      const rot = rep >= 0 ? patchTurn(rep, seed) : blockTurn(x, y, salt);
      make(snap(x), snap(y), rot, rep >= 0 ? patchFill.get(rep)! : f, rep, rep >= 0 ? (((rot + 1) % 2) as Part['rot']) : passiveTurn(x, y, salt, rot));
      filling = false;
    }
    rnd = main;
    vary = mainVary;
  };
  /** The sides at a chip's ends, for the block's turn `rot`, or its own where it was turned to face a stroke. */
  const ends = (chip: Part, rot: Part['rot']): number[] => ((alongStroke.has(chip) ? chip.rot : rot) % 2 ? [1, 3] : [0, 2]);
  rows([LOGIC, CORE], 11.43, 10.16, 5101, (x, y, rot, f, rep) => {
    // As Sub-circuits asks, a surface-mount site holds an op-amp channel, or a pair, placed and wired as one.
    if (rep < 0 && unitHere(x, y, OPAMP_SHARE, 1) && unitDraw(x, y, 1) >= era)
      for (const dual of unitDraw(x, y, 2) < 0.6 ? [true, false] : [false])
        for (const r of [rot, (rot + 2) % 4] as Part['rot'][]) if (putUnit(opampChannel(chip, dual), x, y, r, [LOGIC, CORE, PASSIVES], 0.6)) return;
    // A repeating block is one chip over and over: no accessories among them.
    const drawn = rnd();
    const pick = rep >= 0 ? 1 : drawn;
    if (pick < 0.06 * (1 - era) && few({ kind: 'slide-switch', size: [] }, x, y, rot, [LOGIC, CORE])) return;
    if (pick >= 0.06 * (1 - era) && pick < 0.12 && few(variant({ kind: 'header', size: [4 + 2 * Math.floor(rnd() * 5), 2] }), x, y, rot, [LOGIC, CORE])) return;
    if (pick >= 0.12 && pick < 0.12 + 0.1 * era && few({ kind: 'seven-segment', size: [] }, x, y, rot, [LOGIC, CORE])) return;
    const old = aged();
    let accessory: string | undefined;
    if (old && pick >= 0.22 && pick < 0.35) accessory = pick < 0.29 ? 'opto-slot' : pick < 0.32 ? 'sounder' : 'piezo';
    if (pick >= 0.35 && pick < 0.46) accessory = old ? 'encoder' : 'radio-module';
    if (old && pick >= 0.46 && pick < 0.56) accessory = pick < 0.51 ? 'pot' : 'toggle';
    if (accessory && few(variant({ kind: accessory, size: [] }, old), x, y, rot, [LOGIC, CORE])) return;
    // Darker ground takes the bigger chips, and with Size follows tone the long, dark-topped ones over small QFNs.
    const s: Spec = old
      ? { kind: 'dip', size: rnd() < 0.25 ? [8 + 2 * bySize(5, f), 1] : [8 + 2 * bySize(5, f)], ...spent(1) }
      : f < 0.25 + 0.25 * sizeTone && rnd() < 0.6 + 0.3 * sizeTone
        ? { kind: 'sot', size: [[3, 5, 6][Math.floor(rnd() * 3)]] }
        : rnd() < 0.2 * (1 - sizeTone * upAt(f))
          ? { kind: 'qfn', size: [rnd() < 0.5 ? 4 : 5, 0.9, 0.5, rnd() < 0.5 ? 4 : 5], ...spent(1) }
          : { kind: 'gull', size: [...GULLS[LOGIC_PARTS[bySize(LOGIC_PARTS.length, f)]]], ...spent(1) };
    const chipPart = put(s, x, y, rot, [LOGIC, CORE]);
    if (chipPart) beside(chipPart, passive(CAP), [LOGIC, CORE, PASSIVES], ends(chipPart, rot), 0.5);
  });

  // Passives: arrays of resistors and capacitors, with the odd LED, bead, transistor and test point.
  const [L, W] = CHIPS[chip];
  const along = L * 1.65 + 0.6, across = W * 2.2 + 0.7;
  rows([PASSIVES], along, across, 5203, (x, y, rot, f, rep, prot) => {
    // As Sub-circuits asks, a site starts a row of indicators: LEDs, each with its resistor, wired.
    if (rep < 0 && unitHere(x, y, LED_SHARE, 2)) {
      const old = unitDraw(x, y, 3) < era;
      const led: Spec = old ? { kind: 'led-th', size: [3] } : { kind: 'chip', size: [...CHIPS[chip], LED] };
      const res: Spec = old ? { kind: 'axial', size: [...AXIALS.resistor] } : { kind: 'chip', size: [...CHIPS[chip], RES] };
      for (let n = 2 + Math.floor(unitDraw(x, y, 4) * 4); n >= 2; n--)
        for (const r of [prot, (prot + 2) % 4] as Part['rot'][]) if (putUnit(indicatorRow(n, led, res), x, y, r, [PASSIVES, LOGIC], 0.6)) return;
    }
    // A repeating block is a bank of one passive, resistors or capacitors, in one size.
    const r = rep >= 0 ? 0.14 + 0.86 * rnd() : rnd();
    if (rep < 0 && r >= 0.14 && r < 0.14 + 0.06 * era && few({ kind: 'photoresistor', size: [] }, x, y, rot, [PASSIVES, LOGIC])) return;
    const cls = rep >= 0 ? (r < 0.57 ? RES : CAP) : hash(Math.round(y * 3), seedAt(x, y), 5207) < 0.5 ? RES : CAP;
    const s: Spec = r < 0.03 ? transistor() : r < 0.06 ? { kind: 'tp', size: [1.5] } : passive(r < 0.1 ? LED : r < 0.14 ? BEAD : cls, rnd() < 0.5 * upAt(f) && chip !== '0805' ? UP[chip] : paler(chip, f));
    filler(put(s, x, y, prot, [PASSIVES, LOGIC]));
  });
  // Small parts in the gaps between the big ones of the darker blocks, as many as their tone asks.
  rows([LOGIC, CORE, POWER], along, across, 5251, (x, y, _rot, f, rep, prot) => {
    // A repeating block keeps its array clear of odd parts.
    if (rep >= 0 || rnd() > f * 0.9) return;
    filler(put(passive(rnd() < 0.6 ? CAP : RES, rnd() < upAt(f) ? UP[chip] : paler(chip, f)), x, y, prot, [LOGIC, CORE, POWER], { need: 0.9 }));
  });
  // Ground-plane areas still carry parts, as on real boards: small chips and passives scattered
  // through the pour, sparser where it is lighter, the pour's hatching round them.
  rows([POUR], 7.62, 6.35, 5281, (x, y, rot, f, _rep, prot) => {
    if (rnd() > 0.22 + 0.3 * f + 0.15 * density) return;
    const r = rnd();
    let s: Spec;
    if (r < 0.04 * (1 - era)) s = { kind: 'mic', size: [] };
    else if (r < 0.12) s = transistor();
    else if (r < 0.2) s = { kind: 'gull', size: [...GULLS['SOIC-8']], ...spent(1) };
    else if (r < 0.2 + 0.08 * era) s = { kind: 'photoresistor', size: [] };
    else if (f > 0.5 && r >= 0.28 && r < 0.28 + 0.08 * (1 - era)) s = { kind: 'drum-inductor', size: [] };
    else if (r >= 0.36 && r < 0.36 + 0.07 * (1 - era)) s = { kind: 'coax', size: [] };
    else if (r >= 0.43 && r < 0.43 + 0.09 * (1 - era)) s = { kind: 'tantalum', size: [] };
    else if (r >= 0.52 && r < 0.52 + 0.07 * (1 - era)) s = { kind: 'reflective-sensor', size: [] };
    else s = passive(r < 0.6 ? CAP : RES);
    // Once the board has its share of one of the few, a plain passive in its place.
    if (!roomFor(s.kind)) s = passive(r < 0.6 ? CAP : RES);
    // With Alignment off its middle, a passive here turns as those in the passive rows do, a quarter on from the chips.
    const p = counted(put(s, x, y, align !== 0 && s.kind === 'chip' ? prot : rot, [POUR, PASSIVES, LOGIC]));
    if (p && (s.kind === 'gull' || s.kind === 'mic' || s.kind === 'drum-inductor')) beside(p, passive(CAP), [POUR, PASSIVES, LOGIC], ends(p, rot), 0.5);
    else filler(p);
  });
  // A few lone test points and passives on the routing and pour.
  rows([TRACES, POUR], 9, 9, 5309, (x, y, rot, f) => {
    if (rnd() < 0.55 + f * 0.3) return;
    const r = rnd();
    if (r < 0.25 * era && few({ kind: 'loop-tp', size: [] }, x, y, rot, [TRACES, POUR, PASSIVES])) return;
    filler(put(r < 0.5 ? { kind: 'tp', size: [1.5] } : passive(rnd() < 0.5 ? RES : CAP), x, y, 0, [TRACES, POUR, PASSIVES]));
  });

  // Once the ordinary components have sites, only a stroke still short of terminals needs a circuit.
  if (guidance?.strips) assemblies.push(...makeAssemblies());
  if (tune) tuneFillers(tune);

  /** Turn a part by `by` quarter turns about its middle, or the nearest spot with room, its pads with it. */
  const turnPart = (p: Part, by: number): boolean => {
    const rot = ((p.rot + by) % 4) as Part['rot'];
    const s: Spec = { kind: p.kind, size: p.size, sink: p.sink };
    occ.release(p.x - p.cx, p.y - p.cy, p.x + p.cx, p.y + p.cy);
    let at: [number, number] | null = null;
    let f: Foot | null = fits(s, p.x, p.y, rot, null, { pinned: true });
    if (f) at = [p.x, p.y];
    else near(p.x, p.y, TURN_REACH, (x, y) => !!(f = fits(s, x, y, rot, null, { pinned: true })) && !!(at = [x, y]), false);
    if (!f || !at) {
      occ.take(p.x - p.cx, p.y - p.cy, p.x + p.cx, p.y + p.cy);
      return false;
    }
    const foot: Foot = f;
    const [x, y] = at;
    const [cx, cy] = rot % 2 ? [foot.hw, foot.hl] : [foot.hl, foot.hw];
    occ.take(x - cx, y - cy, x + cx, y + cy);
    foot.pads.forEach((q, k) => Object.assign(pads[p.pads[k]], padAt(q, x, y, rot)));
    Object.assign(p, { x, y, rot, cx, cy });
    return true;
  };
  /** Put a swap pin's part in the place of `p`, or `p` back where it stood when the new part finds no room. */
  const swapPart = (pin: PlacedPin, p: Part): boolean => {
    const old = { ...p };
    drop(new Set([p]));
    fillers.delete(p);
    rnd = pinStream(pin);
    vary = sequence(Math.floor(rnd() * 1e9) + VARY_SALT);
    here(p.x, p.y);
    if (pinPart({ ...pin, kind: pin.swap ?? 'logicChip', x: p.x, y: p.y })) return true;
    const back = addPart(parts, pads, old, old.x, old.y, old.rot, set.seed, old.fill ?? 0);
    Object.assign(back, { ...old, pads: back.pads });
    occ.take(old.x - old.cx, old.y - old.cy, old.x + old.cx, old.y + old.cy);
    return false;
  };
  // Pins that change the part under them, on the board as laid out: first those that take a part
  // away, so a part swapped in has the room they leave, then swaps, then turns, so a part swapped
  // in can be turned too. A part of a circuit drawn along a stroke keeps its place: its copper is
  // already laid.
  const changes = pins.filter((pin) => PIN_KINDS[pin.kind].stage === 'change');
  if (changes.length) {
    const main = rnd, mainVary = vary;
    for (const kind of ['removePart', 'swapPart', 'turnPart'] as const)
      for (const pin of changes) {
        if (pin.kind !== kind) continue;
        const i = partUnder(parts, pin.x, pin.y);
        const p = parts[i];
        if (!p || assemblies.some((g) => g.parts.includes(i))) {
          outcomes[pin.id] = false;
          continue;
        }
        if (kind === 'removePart') {
          drop(new Set([p]));
          fillers.delete(p);
          outcomes[pin.id] = true;
        } else if (kind === 'swapPart') outcomes[pin.id] = swapPart(pin, p);
        // A connector on the edge keeps facing out of it.
        else outcomes[pin.id] = !p.face && turnPart(p, pin.turn ?? 1);
      }
    rnd = main;
    vary = mainVary;
    era = set.era;
    density = set.density;
  }

  // Designators in reading order, each letter counted on its own.
  const order = parts.map((_, i) => i).sort((a, b) => Math.round(parts[b].y / 6) - Math.round(parts[a].y / 6) || parts[a].x - parts[b].x);
  const counts = new Map<string, number>();
  for (const i of order) {
    const prefix = footprint(parts[i].kind, parts[i].size).prefix;
    const n = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, n);
    parts[i].ref = `${prefix}${n}`;
  }
  return { parts, pads, holes, fiducials, assemblies };
}
