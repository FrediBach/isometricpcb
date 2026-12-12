/**
 * Rules for types of component: how likely a type's parts are against the others, and the
 * smallest and largest of them the layout may put down. The drawing sets rules for the whole
 * board, and a mask can set its own for its part of it, mixing over the drawing's across its
 * feather. Pinned parts follow no rule.
 *
 * Size is the longer side of a part's footprint with its pads, in board mm, as the part mix
 * measures it. A part outside its type's sizes is swapped for the nearest in size of the type's
 * catalogue that is inside them; a type made less likely is left out now and then; a type made
 * more likely takes the place of others' parts in the fillers. A rule can also turn a type's parts
 * to lie along the sheet or stand up it, or a mix of the two.
 *
 * Pins follow a rule's sizes and turn, but not its likelihood: a pin asks for its part.
 */
import { AXIALS, CHIPS, GULLS, BEAD, CAP, LED, RES, footprint } from './footprints';
import { EXOTIC_TYPE_IDS, EXOTIC_TYPES, PART_TYPE_IDS, PART_TYPES, partType, type ExoticTypeId, type PartTypeId } from './part-types';
import { hash } from './rng';
import type { Settings } from './settings';
import type { MaskField } from './image-masks';

/** Any type of component, ordinary or exotic. */
export type ComponentTypeId = PartTypeId | ExoticTypeId;
/** Every type of component, in the order the menus list them. */
export const COMPONENT_TYPE_IDS: readonly ComponentTypeId[] = [...PART_TYPE_IDS, ...EXOTIC_TYPE_IDS];
export const isExotic = (t: ComponentTypeId): t is ExoticTypeId => (EXOTIC_TYPE_IDS as readonly string[]).includes(t);
/** A type of component by name, ordinary or exotic. */
export const typeName = (t: ComponentTypeId) => (isExotic(t) ? EXOTIC_TYPES[t] : PART_TYPES[t]);

/** A part to put down: its kind, its size and, for those that can wear one, a heat sink. */
export type PartSpec = { kind: string; size: number[]; sink?: boolean };

/**
 * What a rule sets: likelihood against the usual 1, the smallest and largest size, mm, and the
 * share of its parts that lie with their length across the sheet (horizontal) rather than up it
 * (vertical), 0 to 1; without `turn` they are turned as the layout would.
 */
export type RuleValues = { chance: number; least: number; most: number; turn?: number };
/** A rule for one type of component. At the ends of the type's `SIZE_RANGE` a size is no limit. */
export type PartRule = RuleValues & { type: ComponentTypeId };

/** Most likelihood a rule can set: four times the usual. */
export const CHANCE_MAX = 4;

/** Salt for whether a type made less likely is left out at a site. */
const CHANCE_SALT = 7411;
/** Salt for whether a part of a mixed turn lies across the sheet or up it. */
const TURN_SALT = 7433;
/** Salt for which favoured type takes another's place. */
const SWAP_SALT = 7417;
/** How many of the favoured type's sizes a site tries before it gives up. */
const SWAP_TRIES = 3;

const chip = (cls: number) => (Object.values(CHIPS) as readonly (readonly number[])[]).map((c) => ({ kind: 'chip', size: [...c, cls] }));
const kinds = (...k: string[]) => k.map((kind) => ({ kind, size: [] as number[] }));
const sized = (kind: string, ...sizes: number[][]) => sizes.map((size) => ({ kind, size }));
const range = (a: number, b: number, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);

/** The parts the layout picks from for each type, in all the sizes it uses. */
export const PARTS: Record<ComponentTypeId, PartSpec[]> = {
  resistors: [...chip(RES), { kind: 'axial', size: [...AXIALS.resistor] }, ...sized('sip', [4], [6], [8])],
  capacitors: [
    ...chip(CAP), ...kinds('tantalum', 'film'), ...sized('disc', [5], [6]),
    ...sized('can', [5, 5.4], [6.3, 5.4], [8, 7.6], [10, 9.5]),
    ...sized('radial', [5, 10, 2.5], [6.3, 12.1, 2.5], [8, 14.8, 5], [10, 18, 5]),
  ],
  inductors: [...chip(BEAD), ...sized('inductor', [5, 2.5], [6.6, 3.3], [10, 5.5], [12, 6.6]), ...kinds('drum-inductor', 'toroid')],
  diodes: [{ kind: 'diode', size: [4.3, 2.6, 2.1] }, { kind: 'axial', size: [...AXIALS.signal] }, { kind: 'axial', size: [...AXIALS.rectifier] }],
  leds: [...chip(LED), ...sized('led-th', [3], [5])],
  displays: kinds('seven-segment'),
  transistors: [{ kind: 'sot', size: [3] }, ...sized('to92', [], [1])],
  power: [...kinds('sot223', 'dpak'), ...sized('to220', [], [1])],
  chips: [
    ...sized('sot', [5], [6]),
    ...sized('qfn', [4, 0.9, 0.5, 4], [5, 0.9, 0.5, 5], [7, 0.9, 0.5, 12]),
    ...(Object.values(GULLS) as readonly (readonly number[])[]).map((g) => ({ kind: 'gull', size: [...g] })),
    ...sized('bga', [10, 8, 1.4], [17, 13, 1.9], [27, 20, 2.4]),
    ...range(8, 40, 2).map((n) => ({ kind: 'dip', size: [n] })),
    ...sized('zif', [28, 1], [40, 1]),
  ],
  crystals: sized('crystal', [3.2, 2.5, 0.8, 1], [6, 2, 2, 3], [11.4, 4.7, 3.6, 0], [11, 4.65, 13.5, 2]),
  headers: [...range(4, 14, 2).map((n) => ({ kind: 'header', size: [n, 2] })), ...range(4, 10).map((n) => ({ kind: 'header', size: [n, 1] }))],
  connectors: [...kinds('usbc', 'usba', 'rj45', 'jack', 'sdslot', 'ffc', 'coax'), ...range(2, 6).map((n) => ({ kind: 'jst', size: [n] })), ...sized('terminal', [2], [3])],
  switches: [...sized('switch', [6, 5, 3.5], [12, 7.3, 0, 1]), ...kinds('tact-ra', 'slide-switch', 'toggle'), { kind: 'dip-switch', size: [8] }],
  knobs: [...sized('pot', [], [1]), ...sized('trimmer', [], [1]), ...sized('encoder', [], [1])],
  sensors: kinds('mic', 'photoresistor', 'opto-slot', 'reflective-sensor'),
  sounders: kinds('sounder', 'piezo'),
  batteries: [...sized('cell', [0], [1]), ...sized('coin', [], [1])],
  modules: kinds('radio-module'),
  testPoints: [{ kind: 'tp', size: [1.5] }, ...kinds('loop-tp')],
  valves: sized('valve', [0], [1]),
  nixies: sized('nixie', [0, 0], [0, 1]),
  vfds: kinds('vfd'),
  airCaps: kinds('air-variable'),
  coreMemory: sized('core-memory', [8], [12]),
  airCoils: range(4, 9).flatMap((n) => [1.8, 2.5, 3.2].map((r) => ({ kind: 'air-coil', size: [n, r] }))),
  bareDies: sized('die', [4, 8], [5, 10, 1], [6, 12]),
  dekatrons: sized('dekatron', [0]),
  relays: sized('relay', [1], [2]),
  detectors: kinds('crystal-detector'),
  ferriteRods: sized('ferrite-rod', [40, 4], [56, 5]),
  spiderwebCoils: sized('spiderweb-coil', [11], [16]),
  eproms: sized('eprom', [24], [28]),
  waferSwitches: sized('wafer-switch', [2], [3]),
  reedSwitches: sized('reed-switch', [10], [14]),
  humiditySensors: sized('humidity-sensor', [7], [11]),
  filamentLamps: sized('filament-lamp', [3], [5]),
  potCores: sized('pot-core', [14], [20]),
  movingMeters: sized('moving-meter', [20], [26]),
  flipDots: sized('flip-dot', [2.54], [3.5]),
  magicEyes: sized('magic-eye', [16], [20]),
  cameras: sized('camera', [14], [18]),
  pirSensors: sized('pir', [12], [16]),
  rangefinders: sized('ultrasonic', [10], [16]),
  fans: sized('fan', [20], [25]),
  speakers: sized('speaker', [16], [23]),
  vibrationMotors: sized('vibration-motor', [6], [8]),
  opticalEncoders: sized('optical-encoder', [16], [22]),
  transformers: sized('transformer', [18], [24]),
  springTanks: sized('spring-tank', [38], [50]),
};

/** The longer side of a part's footprint, pads included, mm. */
export function span(kind: string, size: readonly number[]): number {
  const f = footprint(kind, size);
  return 2 * Math.max(f.hl, f.hw);
}

/** Each type's parts with their sizes, smallest first. */
const CATALOGUE = Object.fromEntries(
  COMPONENT_TYPE_IDS.map((t) => [t, PARTS[t].map((spec) => ({ spec, span: span(spec.kind, spec.size) })).sort((a, b) => a.span - b.span)])
) as Record<ComponentTypeId, { spec: PartSpec; span: number }[]>;

/** The sizes each type's parts come in, mm, to the half millimetre: the ends of its rule's size dials. */
export const SIZE_RANGE = Object.fromEntries(
  COMPONENT_TYPE_IDS.map((t) => {
    const c = CATALOGUE[t];
    const lo = Math.floor(c[0].span * 2) / 2, hi = Math.ceil(c[c.length - 1].span * 2) / 2;
    return [t, [lo, hi === lo ? lo + 0.5 : hi]];
  })
) as Record<ComponentTypeId, [number, number]>;

/** A rule that changes nothing: the usual likelihood, and every size. */
export const neutralRule = (type: ComponentTypeId): PartRule => ({ type, chance: 1, least: SIZE_RANGE[type][0], most: SIZE_RANGE[type][1] });

/** The sizes a rule allows, with the ends of the type's range as no limit. */
function limits(t: ComponentTypeId, r: RuleValues): [number, number] {
  const [lo, hi] = SIZE_RANGE[t];
  return [r.least > lo + 1e-6 ? r.least : 0, r.most < hi - 1e-6 ? r.most : Infinity];
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Rules from storage or a link: known types, each once, numbers in range, least no more than most. */
export function validRules(raw: unknown): PartRule[] {
  if (!Array.isArray(raw)) return [];
  const out: PartRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const { type, chance, least, most, turn } = r as Record<string, unknown>;
    if (!COMPONENT_TYPE_IDS.includes(type as ComponentTypeId) || out.some((o) => o.type === type)) continue;
    const t = type as ComponentTypeId;
    const [lo, hi] = SIZE_RANGE[t];
    const l = finite(least) ? Math.max(lo, Math.min(hi, least)) : lo;
    const m = finite(most) ? Math.max(lo, Math.min(hi, most)) : hi;
    out.push({ type: t, chance: finite(chance) ? Math.max(0, Math.min(CHANCE_MAX, chance)) : 1, least: Math.min(l, m), most: Math.max(l, m), ...(finite(turn) ? { turn: Math.max(0, Math.min(1, turn)) } : {}) });
  }
  return out;
}

/** Why a rule turns a part away: its size, or its type's likelihood at that site. */
export type Refusal = 'size' | 'chance';

/**
 * The drawing's rules with the masks' over them, read where a part would stand. Only types some
 * rule names are looked at; every other type keeps the usual likelihood and every size.
 */
export class PartRules {
  private readonly own = new Map<ComponentTypeId, PartRule>();
  /** Every type a rule names, the drawing's or a mask's. */
  private readonly types: ComponentTypeId[];
  private readonly ordinary: ComponentTypeId[];

  constructor(rules: readonly PartRule[], private readonly seed: number, private readonly field?: MaskField) {
    for (const r of rules) this.own.set(r.type, r);
    const named = new Set<ComponentTypeId>([...this.own.keys(), ...(field?.ruleTypes() ?? [])]);
    this.types = COMPONENT_TYPE_IDS.filter((t) => named.has(t));
    this.ordinary = this.types.filter((t) => !isExotic(t));
  }

  /** A type's rule at a position, or undefined where none names it. */
  at(t: ComponentTypeId, x: number, y: number): RuleValues | undefined {
    if (!this.types.includes(t)) return undefined;
    const base = this.own.get(t) ?? neutralRule(t);
    return this.field ? this.field.rule(t, base, x, y) : base;
  }

  private chance(t: ComponentTypeId, x: number, y: number): number {
    return this.at(t, x, y)?.chance ?? 1;
  }

  /** The likeliest of the ordinary types at a position, at least the usual 1. */
  private top(x: number, y: number): number {
    let top = 1;
    for (const t of this.ordinary) top = Math.max(top, this.chance(t, x, y));
    return top;
  }

  /** The highest likelihood an exotic type has anywhere: how many more or fewer of it the board carries. */
  peak(t: ExoticTypeId): number {
    const own = this.own.get(t)?.chance ?? 1;
    return this.field ? Math.max(own, this.field.rulePeak(t, own)) : own;
  }

  /** Whether a part's size is one its type's rule allows at a position. */
  private sizeOk(t: ComponentTypeId, r: RuleValues | undefined, kind: string, size: readonly number[]): boolean {
    if (!r) return true;
    const [lo, hi] = limits(t, r);
    if (lo === 0 && hi === Infinity) return true;
    const s = span(kind, size);
    return s >= lo - 1e-6 && s <= hi + 1e-6;
  }

  /**
   * The part to put down at a position for `s`: itself when its size is allowed, else the part of
   * its type nearest it in size that is, or null when none is. The swap keeps the heat sink.
   */
  sized(s: PartSpec, x: number, y: number): PartSpec | null {
    const t = partType(s.kind, s.size);
    if (!t) return s;
    const r = this.at(t, x, y);
    if (!r || this.sizeOk(t, r, s.kind, s.size)) return s;
    const [lo, hi] = limits(t, r);
    const want = span(s.kind, s.size);
    let best: PartSpec | null = null, gap = Infinity;
    for (const c of CATALOGUE[t]) {
      if (c.span < lo - 1e-6 || c.span > hi + 1e-6) continue;
      const d = Math.abs(c.span - want);
      if (d < gap) [best, gap] = [c.spec, d];
    }
    return best && { ...best, size: [...best.size], ...(s.sink && best.kind === s.kind ? { sink: true } : {}) };
  }

  /**
   * Whether a rule turns a part away at (x, y): its size outside its type's, or its type less
   * likely there than the likeliest. `anchor` is where the choice was made, so a part looked for
   * round a spot is turned away or kept once, wherever round it it is tried.
   */
  refuses(s: PartSpec, x: number, y: number, anchor: readonly [number, number]): Refusal | null {
    const t = partType(s.kind, s.size);
    if (!t) return null;
    // A type no rule names keeps the usual likelihood, which a likelier type still outweighs.
    const r = this.at(t, x, y) ?? (isExotic(t) ? undefined : neutralRule(t));
    if (!r) return null;
    if (!this.sizeOk(t, r, s.kind, s.size)) return 'size';
    const p = isExotic(t) ? r.chance / Math.max(1e-6, this.peak(t)) : r.chance / this.top(x, y);
    if (p >= 1) return null;
    if (p <= 0) return 'chance';
    return hash(Math.round(anchor[0] * 100), Math.round(anchor[1] * 100), COMPONENT_TYPE_IDS.indexOf(t), this.seed, CHANCE_SALT) < p ? null : 'chance';
  }

  /**
   * The quarter turn a part takes at (x, y) for its type's rule, from the `rot` the layout chose:
   * that one when it already lies the way the rule asks, or the next. `across` is the quarter turn
   * that lays a part's length across the sheet. A mixed turn is drawn once at `anchor`.
   */
  turned<R extends number>(s: PartSpec, rot: R, x: number, y: number, anchor: readonly [number, number], across: 0 | 1): R {
    const t = partType(s.kind, s.size);
    const turn = t ? this.at(t, x, y)?.turn : undefined;
    if (!t || turn === undefined) return rot;
    const lies = turn >= 1 || (turn > 0 && hash(Math.round(anchor[0] * 100), Math.round(anchor[1] * 100), COMPONENT_TYPE_IDS.indexOf(t), this.seed, TURN_SALT) < turn);
    const want = lies ? across : 1 - across;
    return (rot % 2 === want ? rot : (rot + 1) % 4) as R;
  }

  /** Whether a part may not stand at a position at all: its size outside its type's, or its type ruled out there. */
  excludes(kind: string, size: readonly number[], x: number, y: number): boolean {
    const t = partType(kind, size);
    const r = t && this.at(t, x, y);
    return !!r && (r.chance <= 0 || !this.sizeOk(t, r, kind, size));
  }

  /**
   * Parts of a likelier type to try in place of `s`, which its own type's likelihood turned away:
   * one such type, picked by how much likelier it is, in its allowed sizes nearest `s`'s.
   * `kept` leaves out types that are switched off.
   */
  swaps(s: PartSpec, x: number, y: number, kept?: (kind: string, size: readonly number[]) => boolean): PartSpec[] {
    const own = partType(s.kind, s.size);
    const base = own ? this.chance(own, x, y) : 1;
    const options: [ComponentTypeId, number][] = [];
    let sum = 0;
    for (const t of this.ordinary) {
      const c = this.chance(t, x, y) - base;
      if (t === own || c <= 0) continue;
      const first = CATALOGUE[t][0].spec;
      if (kept && !kept(first.kind, first.size)) continue;
      options.push([t, c]);
      sum += c;
    }
    if (!options.length) return [];
    let pick = hash(Math.round(x * 100), Math.round(y * 100), this.seed, SWAP_SALT) * sum;
    let t = options[options.length - 1][0];
    for (const [o, c] of options) if ((pick -= c) < 0) {
      t = o;
      break;
    }
    const [lo, hi] = limits(t, this.at(t, x, y)!);
    const want = span(s.kind, s.size);
    return CATALOGUE[t]
      .filter((c) => c.span >= lo - 1e-6 && c.span <= hi + 1e-6)
      .sort((a, b) => Math.abs(a.span - want) - Math.abs(b.span - want))
      .slice(0, SWAP_TRIES)
      .map((c) => ({ ...c.spec, size: [...c.spec.size] }));
  }
}

/** The rules a layout follows, or undefined when neither the drawing nor any mask sets one. */
export function partRules(set: Pick<Settings, 'partRules' | 'seed'>, field?: MaskField): PartRules | undefined {
  const local = field && field.ruleTypes().size > 0 ? field : undefined;
  if (!set.partRules.length && !local) return undefined;
  return new PartRules(set.partRules, set.seed, local);
}
