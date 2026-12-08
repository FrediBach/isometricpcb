import { REF_NIB, type Camera } from './camera';
import { hash } from './rng';

/**
 * Level of detail, one rule per kind of thing.
 *
 * A pen plotter can't draw anything smaller than a few pen widths: below that, lines close up
 * into a blot, cost a pen lift each and spoil what is around them. So every drawn thing asks
 * how big it will be on paper. A rule says how many millimetres (`mm`) a thing must span on
 * paper before it is worth drawing; `m` is how big a typical one is on the board, in board mm,
 * so a typical thing shows from a zoom of `mm / m` and finer. Callers pass the size of the
 * actual thing where they know it, so a big heat sink fin outlasts a small one.
 *
 * Sizes are measured by `cam.size()`: zoom first, then the Detail setting on top (Detail 2
 * keeps things half as big), and a pen broader than 0.35 mm drops things sooner.
 */
export type Rule = {
  /** Typical size in board mm, used when the caller doesn't know the actual size. */
  m: number;
  /** Smallest size on paper worth drawing, mm at Detail 1 with a 0.35 mm pen. */
  mm: number;
  /** What the rule governs, for the documentation. */
  what: string;
};

export const LOD = {
  // Parts
  part: { m: 1, mm: 1.1, what: 'Any part at all: the longer side of its body. Smaller ones are left off the board' },
  crease: { m: 0.8, mm: 0.9, what: 'Corners between two sides of a body that both face the viewer: the shorter side' },
  terminal: { m: 0.3, mm: 0.7, what: 'The metal ends of chip resistors and capacitors: their length' },
  lead: { m: 0.5, mm: 1.05, what: 'Single leads of gull-wing and J-lead packages: their pitch. Below it, a row of leads is one band' },
  pin: { m: 2.54, mm: 1.4, what: 'Header pins standing up: their pitch' },
  pinOne: { m: 0.6, mm: 0.9, what: 'The pin-one dimple on a package top: its diameter' },
  marking: { m: 1.2, mm: 2.2, what: 'Lettering on package tops: its cap height' },
  fin: { m: 1.5, mm: 1.1, what: 'Heat sink fins, and the knurls and threads of shafts and bushings: the gap between two' },
  vent: { m: 4, mm: 3, what: 'The scored vent on a capacitor can: its diameter' },
  // Copper
  trace: { m: 0.25, mm: 0.9, what: 'Traces drawn as two edges rather than one line: their width' },
  pad: { m: 0.5, mm: 0.8, what: 'Pads drawn as outlines: their smaller side' },
  via: { m: 0.6, mm: 0.9, what: 'Vias as a ring: their diameter. Smaller ones are a dot of a ring' },
  viaHole: { m: 0.3, mm: 0.75, what: 'The drilled hole inside a via: its diameter' },
  // Silkscreen
  outline: { m: 1, mm: 1.6, what: 'Silkscreen outlines round parts: the part\'s shorter side' },
  designator: { m: 0.8, mm: 1.7, what: 'Reference designators: their cap height' },
  fiducial: { m: 1, mm: 1.5, what: 'Fiducial marks: their diameter' },
} satisfies Record<string, Rule>;

export type RuleId = keyof typeof LOD;

/** Fades a kind of thing out over one doubling of zoom: thresholds run from ×0.71 to ×1.41. */
const FADE = 1;

/**
 * Whether a thing `m` board mm across is big enough on paper to draw. Pass a stable hash in
 * [0, 1) as `h` and the things of one kind drop out one by one over a band of zooms, not all
 * at once; leave it out for a single yes or no at the rule's size.
 */
export function shows(cam: Camera, rule: Rule, m = rule.m, h = 0.5): boolean {
  return cam.size(m) >= rule.mm * 2 ** ((h - 0.5) * FADE);
}

/** Like `shows()`, with the fade keyed on a place: an integer key, the seed and a salt for this decision. */
export function showsAt(cam: Camera, rule: Rule, m: number, key: readonly [number, number], seed: number, salt: number): boolean {
  return shows(cam, rule, m, hash(key[0], key[1], seed, salt));
}

/** A size in board mm widened, up to `grow` times, until it is at least the rule's size on paper. */
export function atLeast(cam: Camera, rule: Rule, m: number, grow = 2): number {
  return Math.max(m, Math.min(m * grow, rule.mm / cam.lod));
}

/** Board mm between repeated things that keep at least `mm` apart on paper; never closer than `m`. */
export function spaced(cam: Camera, m: number, mm: number): number {
  return Math.max(m, cam.gap(mm) / cam.s);
}

/** The least zoom a typical thing shows at, with a given Detail and pen. */
export function finest(rule: Rule, detail = 1, nib = REF_NIB): number {
  return (rule.mm * nib) / (rule.m * detail * REF_NIB);
}
