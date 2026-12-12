/**
 * The board as laid out: its outline, the zones it is planned in, the parts on it, and the
 * copper and silkscreen between them. Board millimetres, x along the board, y across it
 * (up), z up from the top face; the board's centre is the origin.
 */
import type { RoutingReport } from './route';
import type { Assembly } from './recipes';
import type { Camera } from './camera';
import type { Settings } from './settings';
import type { PinOutcomes } from './image-pins';
import type { BoardArt } from './art';
import { rounded } from './solid';
import type { Deck, DeckReport, DeckSpec } from './stack';

/** The functional blocks a board is planned in, roughly from the lightest on paper to the darkest. */
export const ZONES = ['bare', 'pour', 'traces', 'passives', 'logic', 'core', 'power'] as const;
export type Zone = (typeof ZONES)[number];
export const BARE = 0, POUR = 1, TRACES = 2, PASSIVES = 3, LOGIC = 4, CORE = 5, POWER = 6;

/** What a zone holds, for the plan legend and the documentation. */
export const ZONE_INFO: Record<Zone, { name: string; holds: string }> = {
  bare: { name: 'Bare board', holds: 'Solder mask with the odd trace passing, lettering and fiducials' },
  pour: { name: 'Ground pour', holds: 'Hatched copper stitched with vias, with small parts scattered through it' },
  traces: { name: 'Routing', holds: 'Buses of parallel traces and the vias they change layer at' },
  passives: { name: 'Passives', holds: 'Rows of chip resistors and capacitors, LEDs, test points' },
  logic: { name: 'Logic', holds: 'Small chips in rows, each with its decoupling capacitor, and headers' },
  core: { name: 'Processor', holds: 'A large QFP or BGA ringed by decoupling, with its crystal' },
  power: { name: 'Power', holds: 'Regulators, inductors, electrolytic capacitors, heat sinks' },
};

/** The board's plan: a grid of cells over the board, each with its zone and how full it should be (0 to 1). */
export type Plan = {
  x0: number;
  y0: number;
  cell: number;
  W: number;
  H: number;
  zone: Uint8Array;
  /** The zone explicitly requested by masks or pins, or −1 where every zone's combined mask and pin weight is below 0.5. */
  asked?: Int8Array;
  /** Where in its zone's range of tone the cell should come out: 0 the lightest, 1 the darkest. */
  fill: Float32Array;
  /** 0 where there is no image to match: off the drawing, or transparent. */
  weight: Float32Array;
  /** The image's tone on the cell, 0 dark to 1 paper. */
  tone: Float32Array;
  /**
   * How closely the ground pour is hatched on the cell, 0 (none) to 2 (twice the usual lines):
   * the board's finest tone, set by tuning where the parts leave the drawing too light.
   */
  pour: Float32Array;
};

/** One copper pad of a part, in board mm: centre, half sizes along x and y, round or not. */
export type Pad = { x: number; y: number; hx: number; hy: number; round?: boolean; net: number; part: number; /** What the pin is for. */ role: 'sig' | 'pwr' | 'gnd' | 'nc'; /** Which way a trace leaves it, a unit vector, if it must. */ out?: [number, number] };

/** A part on the board. `rot` turns it by quarter turns; its body and courtyard are in board mm. */
export type Part = {
  kind: string;
  ref: string;
  x: number;
  y: number;
  rot: 0 | 1 | 2 | 3;
  /** Half extents of its courtyard along x and y once turned: what no other part may overlap. */
  cx: number;
  cy: number;
  /** How tall it stands, mm. */
  h: number;
  /** A number of its own for its looks. */
  seed: number;
  /** Size and variety, as the kind reads them. */
  size: number[];
  /** The edge of the board a connector faces out of, as a unit vector. */
  face?: [number, number];
  pads: number[];
  /** Whether a seed pin gave it a seed of its own: its marking then follows that seed alone, not the board's. */
  own?: boolean;
  /** Whether it carries a heat sink. */
  sink?: boolean;
  /** How dark its block should be where it stands, 0 to 1: dark tops hatch closer, and cross-hatch. */
  fill?: number;
};

/** A trace: a polyline in board mm, its width and its net. */
export type Trace = {
  pts: number[];
  width: number;
  net: number;
  /** A corridor lane: a signal crossing an image strip, whose shaped path must stay inside the strip. */
  corridor?: true;
  /** Copper laid along an image strip: a corridor lane or a bank's track. Drawn under `traces/strip`; the pour leaves it a wider clearance. */
  strip?: true;
};
/** A via: centre, outer diameter and drill. */
export type Via = { x: number; y: number; d: number; drill: number; net: number };
/** A mounting hole, plated or not. */
export type Hole = { x: number; y: number; r: number; ring: number };
/** Lettering on the silkscreen: baseline start, direction and cap height, mm. */
export type Text = { text: string; x: number; y: number; dx: number; dy: number; h: number; align: 'left' | 'center' | 'right'; title?: boolean };

/** Bare cells for the title before drawing masks and depth: 0 blocked, 1 near an edge, 2 farther inside. */
export type TitleArea = Pick<Plan, 'x0' | 'y0' | 'cell' | 'W' | 'H'> & { open: Uint8Array; title: string; rev: string };

export type Board = {
  /** Half the board's length and width, mm. */
  hw: number;
  hh: number;
  /** Corner radius, mm. */
  r: number;
  thickness: number;
  /** Whether its edge shows: off, the board runs past the drawing. */
  edge: boolean;
  outline: number[];
  plan: Plan;
  parts: Part[];
  pads: Pad[];
  assemblies?: Assembly[];
  routingReport?: RoutingReport;
  traces: Trace[];
  vias: Via[];
  holes: Hole[];
  fiducials: [number, number][];
  /** Rings (outer first, counter-clockwise) of ground pour, before clearances. */
  pour: number[][];
  silk: number[][];
  text: Text[];
  titleArea?: TitleArea;
  /** What became of each pin in the layout. */
  pins?: PinOutcomes;
  /** Graphics laid in the copper or silkscreen, which nothing is wired to and everything keeps clear of. */
  art?: BoardArt;
  /** Boards standing on this one and on each other, lowest first: on the main board only (`src/stack.ts`). */
  decks?: Deck[];
  /** Every deck asked for, standing or not: what became of it and its spec as it stands, for the panel. On the main board only. */
  stack?: { id: string; report: DeckReport; spec: DeckSpec }[];
  /** The ring the silkscreen keeps inside, where the board is not a rounded rectangle. */
  inner?: number[];
};

export const THICKNESS = 1.6;
/** The proportions a board may take from its picture, length over width. */
export const ASPECT: [number, number] = [0.5, 2.2];

/** The proportions of a board made from a picture: the picture's own, within what boards come in. */
export function boardAspect(pic: { w: number; h: number }): number {
  return Math.max(ASPECT[0], Math.min(ASPECT[1], pic.w / pic.h));
}

/** Head room above the board for the tallest parts, mm, kept free at the top of the drawing area. */
export const HEADROOM = 14;

/**
 * How big the board is: with its edge in view, the largest rectangle that fits the drawing area
 * turned as the view turns it, with room above for tall parts; without, enough to run past every
 * edge of the drawing. `rise` is how high a stack of decks stands over the board, drawn mm
 * (`stackRise()`), kept free above it as well, with the camera lowered by half of it
 * (`mainCamera()` in `src/stack.ts`). Half length and half width, mm.
 */
export function boardSize(cam: Camera, set: Pick<Settings, 'boardEdge' | 'heightScale'>, aspect?: number, rise = 0): [number, number] {
  if (!set.boardEdge) {
    const [x0, y0, x1, y1] = cam.region(HEADROOM * set.heightScale + rise);
    return [Math.max(-x0, x1) + 4, Math.max(-y0, y1) + 4];
  }
  const [rx0, ry0, rx1, ry1] = cam.rect;
  const s = cam.s;
  const cb = Math.abs(cam.cb), sb = Math.abs(cam.sb);
  // Room in sheet mm on each side of the centre, less the board's thickness below and tall parts above.
  const W = (rx1 - rx0) / 2 - 1;
  // A stack of decks rises above the board; the camera is lowered by half its height (`mainCamera()`),
  // so half of it comes out of the room above the board and half out of the room below.
  const lift = (rise / 2 + Math.max(THICKNESS, HEADROOM * set.heightScale * 0.5)) * cam.ca * s;
  const H = (ry1 - ry0) / 2 - lift - 1;
  // |cb|·w + |sb|·h ≤ W / s and |sb|·w + |cb|·h ≤ H / (s·sa), for half sizes w and h.
  const a = W / s;
  const b = Math.max(1, H / (s * cam.sa));
  if (aspect) {
    // Length over width given: the largest board of those proportions.
    const t = Math.min(a / (cb * aspect + sb), b / (sb * aspect + cb));
    return [t * aspect, t];
  }
  let best: [number, number] = [1, 1];
  const consider = (w: number, h: number) => {
    if (!(w > 0 && h > 0)) return;
    if (cb * w + sb * h > a + 1e-6 || sb * w + cb * h > b + 1e-6) return;
    if (w * h > best[0] * best[1]) best = [w, h];
  };
  const det = cb * cb - sb * sb;
  if (Math.abs(det) > 1e-6) consider((a * cb - b * sb) / det, (b * cb - a * sb) / det);
  if (sb > 1e-6) {
    consider(a / (2 * cb), a / (2 * sb));
    consider(b / (2 * sb), b / (2 * cb));
  } else {
    consider(a, b);
  }
  // A corner-on view has no single best: keep the board no longer than real boards come.
  let [w, h] = best;
  if (w > h * 2.2) w = h * 2.2;
  if (h > w * 2.2) h = w * 2.2;
  return [w, h];
}

/** The board's outline, counter-clockwise, with round corners. */
export function boardOutline(hw: number, hh: number, r: number): number[] {
  return rounded(0, 0, 1, 0, hw, hh, Math.max(0.01, r), 6);
}

/** The cell of a plan holding a board position, or -1 off it. */
export function cellAt(p: Plan, x: number, y: number): number {
  const i = Math.floor((x - p.x0) / p.cell), j = Math.floor((y - p.y0) / p.cell);
  return i < 0 || j < 0 || i >= p.W || j >= p.H ? -1 : j * p.W + i;
}

/** A board position turned into a part's frame: the part's own x and y become these board vectors. */
export function axes(rot: Part['rot']): [number, number, number, number] {
  const ux = [1, 0, -1, 0][rot], uy = [0, 1, 0, -1][rot];
  return [ux, uy, -uy, ux];
}
