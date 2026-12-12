/**
 * Footprints: what each kind of part takes up on the board. Pads, courtyard and height come
 * from the real packages' drawings (JEDEC and makers' datasheets), rounded. Everything is in the
 * part's own frame: `a` along its length, `b` across it, before it is turned onto the board.
 * Edge connectors open towards +a, so they are turned to face out over the board's edge.
 */
import { axes, type Pad, type Part } from './board';

/** A pad in a part's own frame: centre, half sizes, round or not, what its pin is for and which way a trace leaves it. */
export type LocalPad = { a: number; b: number; ha: number; hb: number; round?: boolean; role: Pad['role']; out?: [number, number] };
/** A footprint: designator letter, courtyard half length and half width, height and pads. */
export type Foot = { prefix: string; hl: number; hw: number; h: number; pads: LocalPad[] };

/** Chip resistors, capacitors, ferrite beads and LEDs: length, width, height (mm). */
export const CHIPS = {
  '0402': [1.0, 0.5, 0.35],
  '0603': [1.6, 0.8, 0.45],
  '0805': [2.0, 1.25, 0.5],
  '1206': [3.2, 1.6, 0.55],
} as const;
export type ChipSize = keyof typeof CHIPS;
/** What a chip part is: a resistor, a capacitor, a ferrite bead or an LED. */
export const RES = 0, CAP = 1, BEAD = 2, LED = 3;

/** Gull-wing packages: body length, body width, height, pitch, pins per side, span over the leads, sides with leads. */
export const GULLS = {
  'SOIC-8': [4.9, 3.9, 1.5, 1.27, 4, 6.0, 2],
  'SOIC-14': [8.65, 3.9, 1.5, 1.27, 7, 6.0, 2],
  'SOIC-16': [9.9, 3.9, 1.5, 1.27, 8, 6.0, 2],
  'TSSOP-14': [5.0, 4.4, 1.0, 0.65, 7, 6.4, 2],
  'TSSOP-20': [6.5, 4.4, 1.0, 0.65, 10, 6.4, 2],
  'SSOP-28': [10.2, 5.3, 1.8, 0.65, 14, 7.8, 2],
  'LQFP-32': [7, 7, 1.4, 0.8, 8, 9, 4],
  'LQFP-48': [7, 7, 1.4, 0.5, 12, 9, 4],
  'LQFP-64': [10, 10, 1.4, 0.5, 16, 12, 4],
  'LQFP-100': [14, 14, 1.4, 0.5, 25, 16, 4],
  'LQFP-144': [20, 20, 1.4, 0.5, 36, 22, 4],
} as const;
export type Gull = keyof typeof GULLS;

/** Battery holders: length, width and cell diameter (mm), for an AA cell and an 18650 cell. */
export const CELLS = [[57.2, 16, 14.5], [77, 21, 18.4]] as const;
/** The height a DIP socket seats its chip at, mm. */
export const DIP_SEAT = 3.2;
/** How far a ZIF socket's pins sit towards +a of its middle, leaving room for the lever's pivot at −a. */
export const ZIF_SHIFT = 1.25;
/** Half the length of a ZIF socket's body for a chip of `n` pins: 5 mm beyond the pins at the lever's end, 2.5 mm at the other. */
export const zifHalf = (n: number) => ((n / 2 - 1) * 2.54 + 7.5) / 2;

/** The radius of the knob an encoder or a potentiometer may wear, mm. */
export const KNOB_R = 6.3;
/** Axial packages: a resistor, a moulded rectifier diode (DO-41) and a glass signal diode (DO-35): length, diameter, pitch, type. */
export const AXIALS = { resistor: [6.3, 2.4, 10.16, 0], rectifier: [5.2, 2.7, 10.16, 1], signal: [3.8, 1.8, 7.62, 2] } as const;

/**
 * Valves in their sockets, a noval and a seven-pin one: pins and the circle they stand on, the
 * socket's radius, the glass bulb's radius and the height of its straight side, and the height
 * to the tip of its pip (mm).
 */
export const VALVES = [
  { pins: 9, pinR: 5.95, socket: 11, r: 10.6, side: 31, h: 43 },
  { pins: 7, pinR: 4.76, socket: 9.5, r: 9.4, side: 26, h: 37 },
] as const;
/**
 * Nixie tubes standing on their leads, one read from the side (its digits upright, as an IN-14)
 * and one read from the top (its digits lying, as an IN-12): the bulb's radius, the leads'
 * circle, the standoff, the straight side, the dome and the height to the pip (mm).
 */
export const NIXIES = [
  { r: 9, pinR: 6, stand: 3, side: 40, dome: 3.2, h: 48.5 },
  { r: 12, pinR: 7.5, stand: 3, side: 31, dome: 2.4, h: 38.5 },
] as const;
/** A flat fluorescent display: its glass's half length, half width, top and standoff, and its height to the exhaust tip (mm). */
export const VFD = { hl: 27, hw: 9, top: 9, stand: 2, h: 10.5 } as const;
/** An air-variable capacitor: its frame from a0 to a1, its half width, its shaft's axis height and plates' radius, the shaft's end and the height (mm). */
export const AIR_VARIABLE = { a0: -12.5, a1: 7.5, hw: 10, zc: 9.2, R: 7.6, shaft: 13, h: 18 } as const;
/** A core memory plane of n × n cores: its pitch, a core's outer radius, the frame's half size, its height and the plane's (mm). */
export function coreMemory(n: number) {
  const pitch = n > 8 ? 1.905 : 2.54;
  const half = (n * pitch) / 2 + 3;
  return { n, pitch, core: pitch * 0.36, half, zp: 6, h: 6 + 1.6 + pitch * 0.4 };
}
/** An air-core coil: its turns, radius, wire radius, pitch, axis height, half length, where its leads go down and its height (mm). */
export function airCoil(size: readonly number[]) {
  const [turns, r] = size, wire = 0.35, pitch = 1.1;
  const zc = r + 1.4, half = (turns * pitch) / 2;
  return { turns, r, wire, pitch, zc, half, lead: Math.ceil((half + 1.3) / 1.27) * 1.27, h: zc + r + wire };
}
/** Pitch of the bond fingers round a bare die, mm. */
export const DIE_PITCH = 0.65;
/**
 * A dekatron on an octal base in its socket: the octal pins' circle, the socket's radius, the
 * base's radius and height, the bulb's radius and straight side, and the height to its pip (mm).
 */
export const DEKATRON = { pinR: 8.7, socket: 14.5, base: 12.5, baseH: 11, r: 12, side: 30, h: 55 } as const;
/** An open relay under a clear cover: its half length, half width and height, and the pitch of its contact springs (mm). */
export const RELAY = { hl: 14.5, hw: 6.4, h: 21, pitch: 2.54 } as const;
/** A cat's-whisker detector: its base's half length, half width and height, where its cup and its pillar stand along it, and its height (mm). */
export const DETECTOR = { hl: 15, hw: 6, base: 3, cup: 7.62, post: -7.62, h: 15 } as const;
/** A ferrite rod aerial of length L and radius r: the height of its axis, where its clips stand and its coils' extents along it (mm). */
export function ferriteRod(size: readonly number[]) {
  const [L, r] = size, zc = r + 2.6, half = L / 2;
  const clip = Math.round((half - 3) / 1.27) * 1.27;
  return { L, r, zc, half, clip, coil: [-half * 0.3, half * 0.38], loop: [half * 0.46, half * 0.64], h: zc + r + 0.8 };
}

/** Pins that carry power and ground on a chip, as every so many pins: real chips spread them round. */
function roleOf(i: number, n: number): Pad['role'] {
  if (n <= 8) return i === 3 ? 'gnd' : i === 7 ? 'pwr' : 'sig';
  const k = i % 12;
  return k === 5 ? 'gnd' : k === 6 ? 'pwr' : 'sig';
}

function two(hl: number, _hw: number, ha: number, hb: number, gap: number, roles: [Pad['role'], Pad['role']], round = false): LocalPad[] {
  return [
    { a: -gap, b: 0, ha, hb, role: roles[0], round },
    { a: gap, b: 0, ha, hb, role: roles[1], round },
  ].map((p) => ({ ...p, a: Math.max(-hl, Math.min(hl, p.a)) }));
}

/** A row of through-hole pins along `a`, `pitch` apart, at `b`. */
function row(n: number, pitch: number, b: number, r: number, role: Pad['role'] = 'sig', out?: [number, number]): LocalPad[] {
  return Array.from({ length: n }, (_, i) => ({ a: (i - (n - 1) / 2) * pitch, b, ha: r, hb: r, round: true, role, out }));
}

/** How far a link's pins stand out of the top of a deck, mm. */
export const LINK_TIP = 1.6;
/** How tall stacking headers' sockets stand on a deck, mm. */
export const LINK_SOCKET = 8.5;
/** How far castellated pads stand out past their deck's edge, mm. */
export const CASTLE_STAND = 0.6;
/** The parts' grid, mm. */
const GRID_MM = 1.27;

/** Room kept between a pad and the edge of its part's courtyard, mm. */
const PAD_CLEAR = 0.2;

/** The TO-92 moulding and its silk outline share a flat front and a circular back. */
export function to92Ring(p: Part, radius: number, steps: number): number[] {
  const [ux, uy, vx, vy] = axes(p.rot);
  const ring: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = -Math.PI / 6 + (4 * Math.PI / 3) * i / steps;
    const a = radius * Math.cos(angle), b = radius * Math.sin(angle);
    ring.push(p.x + ux * a + vx * b, p.y + uy * a + vy * b);
  }
  return ring;
}

/** The footprint of a kind of part of a given size, its courtyard covering its pads. */
export function footprint(kind: string, size: readonly number[]): Foot {
  const f = shape(kind, size);
  for (const p of f.pads) {
    f.hl = Math.max(f.hl, Math.abs(p.a) + p.ha + PAD_CLEAR);
    f.hw = Math.max(f.hw, Math.abs(p.b) + p.hb + PAD_CLEAR);
  }
  return f;
}

function shape(kind: string, size: readonly number[]): Foot {
  switch (kind) {
    case 'chip': {
      const [L, W, H, cls] = size;
      const ha = Math.max(0.25, L * 0.3), hb = W * 0.6;
      const prefix = ['R', 'C', 'FB', 'D'][cls];
      return { prefix, hl: L / 2 + ha * 0.6 + 0.2, hw: hb + 0.2, h: H, pads: two(L, W, ha, hb, L / 2 - ha * 0.2, cls === CAP ? ['pwr', 'gnd'] : ['sig', 'sig']) };
    }
    case 'gull': {
      const [L, W, H, pitch, n, span, sides] = size;
      const ha = pitch * 0.28, hb = (span - W) / 4 + 0.35;
      const pads: LocalPad[] = [];
      const along = (k: number) => (k - (n - 1) / 2) * pitch;
      // Pin one at the left of the near long side, then counter-clockwise round the package.
      for (let k = 0; k < n; k++) pads.push({ a: along(k), b: -(span / 2 - hb + 0.15), ha, hb, role: 'sig', out: [0, -1] });
      if (sides === 4) for (let k = 0; k < n; k++) pads.push({ a: span / 2 - hb + 0.15, b: along(k), ha: hb, hb: ha, role: 'sig', out: [1, 0] });
      for (let k = 0; k < n; k++) pads.push({ a: -along(k), b: span / 2 - hb + 0.15, ha, hb, role: 'sig', out: [0, 1] });
      if (sides === 4) for (let k = 0; k < n; k++) pads.push({ a: -(span / 2 - hb + 0.15), b: -along(k), ha: hb, hb: ha, role: 'sig', out: [-1, 0] });
      pads.forEach((p, i) => (p.role = roleOf(i, pads.length)));
      const half = sides === 4 ? span / 2 + 0.35 : L / 2 + 0.35;
      return { prefix: 'U', hl: half, hw: span / 2 + 0.35, h: H, pads };
    }
    case 'sot': {
      // SOT-23 with 3, 5 or 6 leads.
      const n = size[0];
      const near = n === 3 ? [-0.95, 0.95] : [-0.95, 0, 0.95];
      const far = n === 3 ? [0] : n === 5 ? [0.95, -0.95] : [0.95, 0, -0.95];
      const pads: LocalPad[] = [
        ...near.map((a) => ({ a, b: -1.1, ha: 0.3, hb: 0.5, role: 'sig' as const, out: [0, -1] as [number, number] })),
        ...far.map((a) => ({ a, b: 1.1, ha: 0.3, hb: 0.5, role: 'sig' as const, out: [0, 1] as [number, number] })),
      ];
      if (n > 3) pads[1].role = 'gnd';
      return { prefix: n === 3 ? 'Q' : 'U', hl: 1.75, hw: 1.85, h: 1.1, pads };
    }
    case 'sot223': {
      const pads: LocalPad[] = [-2.3, 0, 2.3].map((a, i) => ({ a, b: -3.15, ha: 0.45, hb: 0.85, role: (i === 0 ? 'gnd' : 'sig') as Pad['role'], out: [0, -1] as [number, number] }));
      pads.push({ a: 0, b: 3.15, ha: 1.7, hb: 0.85, role: 'pwr', out: [0, 1] });
      return { prefix: 'U', hl: 3.6, hw: 4.3, h: 1.7, pads };
    }
    case 'dpak': {
      const pads: LocalPad[] = [-2.28, 2.28].map((a) => ({ a, b: -4.2, ha: 0.55, hb: 1.1, role: 'sig' as const, out: [0, -1] as [number, number] }));
      pads.push({ a: 0, b: 1.6, ha: 3.2, hb: 3.0, role: 'pwr' });
      return { prefix: 'Q', hl: 3.6, hw: 5.7, h: 2.3, pads };
    }
    case 'qfn': {
      const [S, H, pitch, n] = size;
      const pads: LocalPad[] = [];
      const along = (k: number) => (k - (n - 1) / 2) * pitch;
      const e = S / 2 - 0.2;
      for (let k = 0; k < n; k++) pads.push({ a: along(k), b: -e, ha: pitch * 0.27, hb: 0.45, role: 'sig', out: [0, -1] });
      for (let k = 0; k < n; k++) pads.push({ a: e, b: along(k), ha: 0.45, hb: pitch * 0.27, role: 'sig', out: [1, 0] });
      for (let k = 0; k < n; k++) pads.push({ a: -along(k), b: e, ha: pitch * 0.27, hb: 0.45, role: 'sig', out: [0, 1] });
      for (let k = 0; k < n; k++) pads.push({ a: -e, b: -along(k), ha: 0.45, hb: pitch * 0.27, role: 'sig', out: [-1, 0] });
      pads.forEach((p, i) => (p.role = roleOf(i, pads.length)));
      return { prefix: 'U', hl: S / 2 + 0.6, hw: S / 2 + 0.6, h: H, pads };
    }
    case 'bga': {
      // Balls are hidden under the package; its fan-out leaves from just inside the substrate's edge.
      const [sub, , H] = size;
      const n = Math.max(4, Math.floor(sub / 1.0) - 2);
      const pads: LocalPad[] = [];
      const along = (k: number) => (k - (n - 1) / 2) * ((sub - 2) / (n - 1));
      const e = sub / 2 - 0.4;
      for (let k = 0; k < n; k++) pads.push({ a: along(k), b: -e, ha: 0.2, hb: 0.2, round: true, role: 'sig', out: [0, -1] });
      for (let k = 0; k < n; k++) pads.push({ a: e, b: along(k), ha: 0.2, hb: 0.2, round: true, role: 'sig', out: [1, 0] });
      for (let k = 0; k < n; k++) pads.push({ a: -along(k), b: e, ha: 0.2, hb: 0.2, round: true, role: 'sig', out: [0, 1] });
      for (let k = 0; k < n; k++) pads.push({ a: -e, b: -along(k), ha: 0.2, hb: 0.2, round: true, role: 'sig', out: [-1, 0] });
      pads.forEach((p, i) => (p.role = roleOf(i, pads.length)));
      return { prefix: 'U', hl: sub / 2 + 0.8, hw: sub / 2 + 0.8, h: H, pads };
    }
    case 'can': {
      // An aluminium electrolytic for surface mount: a can on a square plastic base.
      const [D, H] = size;
      return { prefix: 'C', hl: D / 2 + 1.3, hw: D / 2 + 0.5, h: H, pads: two(D / 2 + 1.1, D, 0.9 + D * 0.08, 0.8, D / 2 - 0.2 + 0.35, ['pwr', 'gnd']) };
    }
    case 'radial': {
      const [D, H, pitch] = size;
      return { prefix: 'C', hl: D / 2 + 0.4, hw: D / 2 + 0.4, h: H, pads: two(D, D, 0.75, 0.75, pitch / 2, ['pwr', 'gnd'], true) };
    }
    case 'inductor': {
      const [S, H] = size;
      return { prefix: 'L', hl: S / 2 + 0.6, hw: S / 2 + 0.3, h: H, pads: two(S / 2 + 0.6, S, S * 0.14 + 0.3, S * 0.3, S / 2 - S * 0.06, ['sig', 'pwr']) };
    }
    case 'crystal': {
      const [L, W, H, type] = size;
      // An HC-49/U can standing on two wires, and a 32 kHz watch crystal lying with its wires to two pads at −a.
      if (type === 2) return { prefix: 'Y', hl: L / 2 + 0.3, hw: W / 2 + 0.3, h: H, pads: two(L / 2, W, 0.7, 0.7, 2.44, ['sig', 'sig'], true) };
      if (type === 3) return { prefix: 'Y', hl: L / 2 + 1.6, hw: 1.6, h: W, pads: [-0.95, 0.95].map((b) => ({ a: -L / 2 - 1.1, b, ha: 0.45, hb: 0.42, round: true, role: 'sig' as const, out: [-1, 0] as [number, number] })) };
      return { prefix: 'Y', hl: L / 2 + 0.6, hw: W / 2 + 0.4, h: H, pads: two(L / 2 + 0.6, W, L * 0.12 + 0.2, W * 0.35, L / 2 - L * 0.05, ['sig', 'sig']) };
    }
    case 'diode': {
      const [L, W, H] = size;
      return { prefix: 'D', hl: L / 2 + 0.9, hw: W / 2 + 0.3, h: H, pads: two(L / 2 + 0.9, W, 0.8, W * 0.45, L / 2 + 0.1, ['sig', 'pwr']) };
    }
    case 'switch': {
      const [S, H] = size;
      const pads: LocalPad[] = [-1, 1].flatMap((sa) => [-1, 1].map((sb) => ({ a: sa * (S / 2 + 0.6), b: sb * (S / 2 - 1.2), ha: 0.6, hb: 0.5, role: (sb < 0 ? 'sig' : 'gnd') as Pad['role'] })));
      return { prefix: 'SW', hl: S / 2 + 1.3, hw: S / 2 + 0.3, h: H, pads };
    }
    case 'sip': {
      const n = size[0];
      return { prefix: 'RN', hl: n * 1.27, hw: 1.3, h: 4.2, pads: row(n, 2.54, 0, 0.75) };
    }
    case 'dip-switch': {
      const n = size[0];
      return { prefix: 'SW', hl: n * 1.27, hw: 4.6, h: 3.8, pads: [...row(n, 2.54, -3.81, 0.8, 'sig', [0, -1]), ...row(n, 2.54, 3.81, 0.8, 'sig', [0, 1])] };
    }
    case 'trimmer':
      // Size 1 is a multi-turn cermet trimmer: a tall box with its screw at one end and its pins in a line.
      if (size[0] === 1) return { prefix: 'RV', hl: 4.97, hw: 2.6, h: 10, pads: row(3, 2.54, -1.0, 0.7, 'sig', [0, -1]) };
      return { prefix: 'RV', hl: 3.8, hw: 3.3, h: 4.5, pads: row(3, 2.54, -2.54, 0.7, 'sig', [0, -1]) };
    case 'slide-switch': {
      const pads: LocalPad[] = [-2, 0, 2].map((a) => ({ a, b: -1.8, ha: 0.45, hb: 0.65, role: 'sig', out: [0, -1] }));
      for (const a of [-2.9, 2.9]) pads.push({ a, b: 1.5, ha: 0.65, hb: 0.6, role: 'gnd', out: [0, 1] });
      return { prefix: 'SW', hl: 3.6, hw: 1.8, h: 3.2, pads };
    }
    case 'mic':
      return { prefix: 'MK', hl: 2.2, hw: 1.7, h: 1.2, pads: [
        { a: -1.45, b: -0.8, ha: 0.45, hb: 0.4, role: 'sig', out: [-1, 0] },
        { a: -1.45, b: 0.8, ha: 0.45, hb: 0.4, role: 'pwr', out: [-1, 0] },
        { a: 1.45, b: 0, ha: 0.45, hb: 0.9, role: 'gnd', out: [1, 0] },
      ] };
    case 'to92':
      // Size 1 is a TO-18 metal can: its flange and tab stand a little wider than the moulding.
      if (size[0] === 1) return { prefix: 'Q', hl: 3.3, hw: 3.3, h: 6.6, pads: row(3, 1.27, 0, 0.48, 'sig', [0, -1]) };
      return { prefix: 'Q', hl: 2.7, hw: 2.7, h: 6.1, pads: row(3, 1.27, 0, 0.48, 'sig', [0, -1]) };
    case 'film':
      return { prefix: 'C', hl: 3.9, hw: 1.7, h: 6.5, pads: two(3.9, 1.7, 0.7, 0.7, 2.5, ['pwr', 'gnd'], true) };
    case 'tantalum':
      return { prefix: 'C', hl: 3.5, hw: 1.9, h: 2.8, pads: [
        { a: -2.7, b: 0, ha: 0.8, hb: 1.2, role: 'pwr', out: [-1, 0] },
        { a: 2.7, b: 0, ha: 0.8, hb: 1.2, role: 'gnd', out: [1, 0] },
      ] };
    case 'coax':
      return { prefix: 'J', hl: 2.1, hw: 2.1, h: 2.15, pads: [
        { a: -1.85, b: 0, ha: 0.65, hb: 0.45, role: 'sig', out: [-1, 0] },
        { a: 0, b: -1.85, ha: 1.05, hb: 0.6, role: 'gnd', out: [0, -1] },
        { a: 0, b: 1.85, ha: 1.05, hb: 0.6, role: 'gnd', out: [0, 1] },
      ] };
    case 'opto-slot': {
      const pads = [...row(2, 2.54, -2.54, 0.7, 'sig', [0, -1]), ...row(2, 2.54, 2.54, 0.7, 'sig', [0, 1])];
      pads[1].role = 'gnd';
      pads[3].role = 'gnd';
      return { prefix: 'U', hl: 2.85, hw: 4.9, h: 6.5, pads };
    }
    case 'sounder':
      return { prefix: 'BZ', hl: 5.8, hw: 5.8, h: 7, pads: two(5.8, 5.8, 0.8, 0.8, 2.5, ['pwr', 'gnd'], true) };
    case 'radio-module': {
      // Both rows stop before the printed antenna at the +a end of the module.
      const pads: LocalPad[] = [];
      for (const side of [-1, 1])
        for (let i = 0; i < 5; i++)
          pads.push({ a: -4.8 + i * 1.5, b: side * 3.9, ha: 0.4, hb: 0.65, role: i === 0 ? 'gnd' : i === 1 && side < 0 ? 'pwr' : 'sig', out: [0, side] });
      return { prefix: 'U', hl: 6.3, hw: 4.3, h: 2.4, pads };
    }
    case 'reflective-sensor': {
      const pads: LocalPad[] = [];
      for (const side of [-1, 1])
        for (const a of [-1.55, 1.55])
          pads.push({ a, b: side * 1.6, ha: 0.5, hb: 0.55, role: side < 0 ? 'gnd' : 'sig', out: [0, side] });
      return { prefix: 'U', hl: 3.2, hw: 1.9, h: 2, pads };
    }
    case 'encoder': {
      // Size 1 wears a knob, which takes more room than the encoder itself.
      const pads = row(3, 2.54, -3.8, 0.7, 'sig', [0, -1]);
      pads[1].role = 'gnd';
      for (const side of [-1, 1])
        pads.push({ a: side * 4.6, b: 1, ha: 0.9, hb: 0.9, round: true, role: 'gnd', out: [side, 0] });
      if (size[0] === 1) return { prefix: 'SW', hl: KNOB_R + 0.3, hw: KNOB_R + 0.3, h: 16.5, pads };
      return { prefix: 'SW', hl: 5.3, hw: 4.6, h: 12.5, pads };
    }
    case 'loop-tp':
      return { prefix: 'TP', hl: 1.9, hw: 1.55, h: 5.2, pads: [{ a: 0, b: 0, ha: 0.95, hb: 0.95, round: true, role: 'sig', out: [0, -1] }] };
    case 'photoresistor':
      return { prefix: 'R', hl: 2.8, hw: 2.8, h: 3.3, pads: two(2.8, 2.8, 0.65, 0.65, 1.7, ['sig', 'sig'], true) };
    case 'seven-segment': {
      // The eight LED anodes share two common cathode pins in the middle of the rows.
      const pads: LocalPad[] = [];
      for (const side of [-1, 1])
        for (let i = -2; i <= 2; i++)
          pads.push({ a: side * 3.81, b: -side * i * 2.54, ha: 0.75, hb: 0.75, round: true, role: i === 0 ? 'gnd' : 'sig', out: [side, 0] });
      return { prefix: 'DS', hl: 5.4, hw: 7.4, h: 6.2, pads };
    }
    case 'drum-inductor':
      return { prefix: 'L', hl: 4.1, hw: 3.5, h: 4.5, pads: [
        { a: -3.2, b: 0, ha: 0.85, hb: 1.55, role: 'sig', out: [-1, 0] },
        { a: 3.2, b: 0, ha: 0.85, hb: 1.55, role: 'pwr', out: [1, 0] },
      ] };
    case 'ffc': {
      const pads: LocalPad[] = Array.from({ length: 8 }, (_, i) => ({ a: -2.8, b: i - 3.5, ha: 0.65, hb: 0.3, role: 'sig', out: [-1, 0] }));
      for (const side of [-1, 1]) pads.push({ a: 0.7, b: side * 5.6, ha: 0.9, hb: 0.65, role: 'gnd', out: [0, side] });
      return { prefix: 'J', hl: 3.2, hw: 5.9, h: 2.45, pads };
    }
    case 'toroid':
      return { prefix: 'L', hl: 5.6, hw: 4.9, h: 4.2, pads: two(5.4, 4.5, 0.8, 0.8, 4.8, ['sig', 'pwr'], true) };

    case 'header': {
      const [cols, rows] = size;
      const pads = Array.from({ length: rows }, (_, r) => row(cols, 2.54, (r - (rows - 1) / 2) * 2.54, 0.8)).flat();
      pads[0].role = 'pwr';
      pads[pads.length - 1].role = 'gnd';
      return { prefix: 'J', hl: (cols * 2.54) / 2 + 0.3, hw: (rows * 2.54) / 2 + 0.3, h: 8.5, pads };
    }
    case 'link':
    case 'link-top': {
      // A deck's link: on the board under it, a socket strip with the plug's spacer on it (or bare
      // legs, for stacking headers), standing as tall as the gap (`size[2]`) so it meets the deck;
      // on the deck, the pins' tips through it, or stacking headers' sockets (`size[3]` 1).
      const [cols, rows, gap, variant = 0] = size;
      const pads = Array.from({ length: rows }, (_, r) => row(cols, 2.54, (r - (rows - 1) / 2) * 2.54, 0.8)).flat();
      pads[0].role = 'pwr';
      pads[pads.length - 1].role = 'gnd';
      return { prefix: 'J', hl: (cols * 2.54) / 2 + 0.3, hw: (rows * 2.54) / 2 + 0.3, h: kind === 'link' ? gap : variant === 1 ? LINK_SOCKET : LINK_TIP, pads };
    }
    case 'mezz': {
      // A fine-pitch mezzanine connector: two rows of pins 0.635 mm apart, receptacle and plug
      // together as tall as the gap (`size[1]`), the deck's half hidden under it.
      const [n, gap] = size;
      const pads: LocalPad[] = [-1, 1].flatMap((s) => Array.from({ length: n }, (_, i) => ({ a: (i - (n - 1) / 2) * 0.635, b: s * 1.4, ha: 0.16, hb: 0.45, role: 'sig' as const, out: [0, s] as [number, number] })));
      pads[0].role = 'pwr';
      pads[pads.length - 1].role = 'gnd';
      return { prefix: 'J', hl: (n * 0.635) / 2 + 1.2, hw: 2.1, h: gap, pads };
    }
    case 'castle':
    case 'castle-top': {
      // A castellated deck's edge, its pins on the grid along it, outwards along +y: on the board
      // under it, pads reaching from under the deck to stand out past its edge (which runs 1.27 mm
      // out from the part's middle); on the deck, a pad round each half-hole.
      const [n] = size;
      const under = kind === 'castle';
      const [b0, b1] = under ? [GRID_MM - 1, GRID_MM + CASTLE_STAND] : [GRID_MM - 1, GRID_MM];
      const pads = Array.from({ length: n }, (_, i): LocalPad => ({ a: (i - (n - 1) / 2) * GRID_MM, b: (b0 + b1) / 2, ha: 0.4, hb: (b1 - b0) / 2, role: i === 0 ? 'pwr' : i === n - 1 ? 'gnd' : 'sig' }));
      return { prefix: 'J', hl: (n * GRID_MM) / 2, hw: under ? GRID_MM + CASTLE_STAND + 0.1 : GRID_MM + 0.03, h: 0, pads };
    }
    case 'card-socket': {
      // A low edge-card socket across the card's end (which runs 1.27 mm out from the part's
      // middle along +y), as tall as the gap so the card rests on it, its contacts' tails behind it.
      const [n, gap] = size;
      const pads = Array.from({ length: n }, (_, i): LocalPad => ({ a: (i - (n - 1) / 2) * 0.635, b: 2.3, ha: 0.16, hb: 0.4, role: i === 0 ? 'pwr' : i === n - 1 ? 'gnd' : 'sig', out: [0, 1] }));
      return { prefix: 'J', hl: (n * 0.635) / 2 + 2, hw: 2.8, h: gap, pads };
    }
    case 'card-fingers': {
      // A card's gold fingers, running in from its end (1.27 mm out from the part's middle along +y).
      const [n] = size;
      const pads = Array.from({ length: n }, (_, i): LocalPad => ({ a: (i - (n - 1) / 2) * 0.635, b: GRID_MM - 1.6, ha: 0.17, hb: 1.4, role: i === 0 ? 'pwr' : i === n - 1 ? 'gnd' : 'sig' }));
      return { prefix: 'J', hl: (n * 0.635) / 2 + 0.3, hw: 1.75, h: 0, pads };
    }
    case 'usbc':
      return { prefix: 'J', hl: 3.9, hw: 4.8, h: 3.2, pads: [...Array.from({ length: 12 }, (_, i) => ({ a: -3.6, b: (i - 5.5) * 0.5, ha: 0.55, hb: 0.15, role: 'sig' as const, out: [-1, 0] as [number, number] })), ...[-1, 1].map((s) => ({ a: -1, b: s * 4.3, ha: 0.9, hb: 0.5, role: 'gnd' as const }))] };
    case 'usba':
      return { prefix: 'J', hl: 7.2, hw: 7.3, h: 7, pads: [...row(4, 2.5, 0, 0.5, 'sig', [-1, 0]).map((p) => ({ ...p, a: -5.6, b: p.a })), ...[-1, 1].map((s) => ({ a: -2.5, b: s * 6.6, ha: 1.1, hb: 1.1, round: true, role: 'gnd' as const }))] };
    case 'rj45':
      return { prefix: 'J', hl: 11, hw: 8.3, h: 13.5, pads: [...row(8, 1.02, 0, 0.45, 'sig', [-1, 0]).map((p, i) => ({ ...p, a: -7 - (i % 2) * 1.8, b: p.a })), ...[-1, 1].map((s) => ({ a: -2, b: s * 5.7, ha: 1.6, hb: 1.6, round: true, role: 'gnd' as const }))] };
    case 'jack':
      return { prefix: 'J', hl: 7.4, hw: 4.8, h: 11, pads: [{ a: -6, b: 0, ha: 1.5, hb: 1.5, round: true, role: 'pwr' }, { a: -1, b: 0, ha: 1.5, hb: 1.5, round: true, role: 'gnd' }, { a: -3.5, b: 4.4, ha: 1.4, hb: 1.4, round: true, role: 'gnd' }] };
    case 'jst': {
      // A second size of 1 is the side-entry kind: lower and deeper, the plug going in from +a.
      const n = size[0], side = size[1] === 1;
      const pads = row(n, 2, 0, 0.5, 'sig', [-1, 0]).map((p) => ({ ...p, a: side ? -2.6 : -1.7, b: p.a }));
      return { prefix: 'J', hl: side ? 3.5 : 2.6, hw: (n * 2 + 2) / 2 + 0.3, h: side ? 4.5 : 6, pads };
    }
    case 'terminal': {
      const n = size[0];
      const pads = row(n, 5.08, 0, 1.3, 'pwr', [-1, 0]).map((p) => ({ ...p, a: -0.5, b: p.a }));
      return { prefix: 'J', hl: 4.2, hw: (n * 5.08) / 2 + 0.4, h: 10, pads };
    }
    case 'sdslot':
      return { prefix: 'J', hl: 7.9, hw: 7.6, h: 1.9, pads: Array.from({ length: 9 }, (_, i) => ({ a: -7.6, b: (i - 4) * 1.1, ha: 0.6, hb: 0.3, role: 'sig' as const, out: [-1, 0] as [number, number] })) };
    case 'to220': {
      if (size[0] === 1) {
        // Laid flat with its tab screwed to the board: the legs bent down at −a, the screw at +a.
        const pads = row(3, 2.54, 0, 0.9, 'sig', [-1, 0]).map((p) => ({ ...p, a: -9.2, b: p.a }));
        pads[1].role = 'gnd';
        return { prefix: 'U', hl: 10.3, hw: 5.3, h: 4.5, pads };
      }
      const pads = row(3, 2.54, -2.2, 0.9, 'sig', [0, -1]);
      pads[1].role = 'gnd';
      return { prefix: 'U', hl: 5.4, hw: 3.4, h: 18.5, pads };
    }
    case 'dip': {
      // A second size of 1 seats the chip in a socket, which is wider and longer than the chip.
      const n = size[0] / 2, socket = size[1] === 1;
      const pads: LocalPad[] = [...row(n, 2.54, -3.81, 0.8, 'sig', [0, -1]), ...row(n, 2.54, 3.81, 0.8, 'sig', [0, 1]).reverse()];
      pads[n - 1].role = 'gnd';
      pads[2 * n - 1].role = 'pwr';
      return { prefix: 'U', hl: (n * 2.54) / 2 + (socket ? 1.2 : 0.6), hw: socket ? 5.4 : 4.8, h: socket ? DIP_SEAT + 4.2 : 4.2, pads };
    }
    case 'zif': {
      // Rows 15.24 mm apart, shifted towards +a: the lever's pivot takes the −a end.
      const [N, filled] = size;
      const n = N / 2;
      const pads: LocalPad[] = [...row(n, 2.54, -7.62, 0.8, 'sig', [0, -1]), ...row(n, 2.54, 7.62, 0.8, 'sig', [0, 1]).reverse()].map((p) => ({ ...p, a: p.a + ZIF_SHIFT }));
      pads[n - 1].role = 'gnd';
      pads[2 * n - 1].role = 'pwr';
      return { prefix: filled ? 'U' : 'XU', hl: zifHalf(N) + 0.3, hw: 10.4, h: filled ? 14 : 22, pads };
    }
    case 'led-th': {
      // A 3 or 5 mm LED on its flange: anode at −a, cathode by the flat at +a.
      const D = size[0], F = D + 0.8;
      return { prefix: 'D', hl: F / 2 + 0.3, hw: F / 2 + 0.3, h: D > 4 ? 9.6 : 6.3, pads: two(F / 2, F / 2, 0.75, 0.75, 1.27, ['pwr', 'sig'], true) };
    }
    case 'pot': {
      // A 9 mm panel potentiometer standing up: three pins at the front, two mounting legs at the sides.
      const pads = row(3, 2.54, -6.1, 0.7, 'sig', [0, -1]);
      pads[0].role = 'gnd';
      pads[2].role = 'pwr';
      for (const side of [-1, 1]) pads.push({ a: side * 4.4, b: 1.2, ha: 1.0, hb: 1.0, round: true, role: 'gnd' });
      // Size 1 wears a knob, wider than the body and centred on the shaft.
      if (size[0] === 1) return { prefix: 'RV', hl: KNOB_R + 0.3, hw: KNOB_R + 1.2, h: 21, pads };
      return { prefix: 'RV', hl: 5.5, hw: 6.9, h: 16, pads };
    }
    case 'toggle':
      // A miniature toggle switch: three pins under its body, the common one in the middle.
      return { prefix: 'SW', hl: 4.3, hw: 3.6, h: 22, pads: row(3, 2.54, 0, 0.75) };
    case 'tact-ra': {
      // A right-angle tactile switch on the edge: two pins at the back, two pegs, the plunger out at +a.
      const pads: LocalPad[] = [-2.25, 2.25].map((b) => ({ a: -3.2, b, ha: 0.5, hb: 0.5, round: true, role: 'sig' as const, out: [-1, 0] as [number, number] }));
      for (const side of [-1, 1]) pads.push({ a: 0.4, b: side * 3.25, ha: 0.55, hb: 0.55, round: true, role: 'gnd' });
      return { prefix: 'SW', hl: 4.6, hw: 3.9, h: 3.5, pads };
    }
    case 'cell': {
      // A holder for one AA cell (size 0) or one 18650 cell (size 1), plus at +a.
      const [L, W, D] = CELLS[size[0] ? 1 : 0];
      return { prefix: 'BT', hl: L / 2 + 0.3, hw: W / 2 + 0.3, h: 1.0 + D + 0.3, pads: [
        { a: -(L / 2 - 2.2), b: 0, ha: 0.9, hb: 0.9, round: true, role: 'gnd' },
        { a: L / 2 - 2.2, b: 0, ha: 0.9, hb: 0.9, round: true, role: 'pwr' },
      ] };
    }
    case 'piezo':
      // A bare piezo disc on a foam ring, its two wires soldered to pads beyond its +a edge.
      return { prefix: 'BZ', hl: 11.5, hw: 10.3, h: 3.4, pads: [-2.54, 2.54].map((b, i) => ({ a: 10.3, b, ha: 0.8, hb: 0.8, round: true, role: (i ? 'gnd' : 'pwr') as Pad['role'], out: [1, 0] as [number, number] })) };
    case 'axial': {
      // A fourth size of 1 is a moulded rectifier diode, 2 a glass signal diode; both with their cathode band at +a.
      const [L, D, pitch, type] = size;
      return { prefix: type ? 'D' : 'R', hl: pitch / 2 + 1, hw: D / 2 + 0.6, h: D + 0.6, pads: two(pitch / 2 + 1, D, 0.8, 0.8, pitch / 2, ['sig', 'sig'], true).map((p, i) => ({ ...p, a: i ? Math.max(p.a, L / 2 + 1) : Math.min(p.a, -L / 2 - 1) })) };
    }
    case 'disc': {
      const [D] = size;
      return { prefix: 'C', hl: D / 2 + 0.4, hw: 1.8, h: D + 2, pads: two(D, 2, 0.7, 0.7, 1.27, ['pwr', 'gnd'], true) };
    }
    case 'coin':
      // Size 1 is the through-hole holder: drilled pins for its clip and for the contact under the cell.
      if (size[0] === 1) return { prefix: 'BT', hl: 11.5, hw: 10.8, h: 4.2, pads: [{ a: -10.6, b: 0, ha: 0.9, hb: 0.9, round: true, role: 'pwr' }, { a: 10.6, b: 0, ha: 0.9, hb: 0.9, round: true, role: 'pwr' }, { a: 0, b: 0, ha: 1.0, hb: 1.0, round: true, role: 'gnd' }] };
      return { prefix: 'BT', hl: 11.5, hw: 10.8, h: 4.2, pads: [{ a: -11, b: 0, ha: 1.2, hb: 1.4, role: 'pwr' }, { a: 11, b: 0, ha: 1.2, hb: 1.4, role: 'pwr' }, { a: 0, b: 0, ha: 3, hb: 3, round: true, role: 'gnd' }] };
    case 'magic-eye':
    case 'valve': {
      // A noval valve (size 0) or a smaller seven-pin one (1) in its socket: the pins on a circle with one place left empty.
      const v = VALVES[kind === 'valve' && size[0] ? 1 : 0];
      const pads: LocalPad[] = Array.from({ length: v.pins }, (_, i) => {
        const t = (i / (v.pins + 1)) * Math.PI * 2 + Math.PI / 2;
        return { a: Math.cos(t) * v.pinR, b: Math.sin(t) * v.pinR, ha: 0.8, hb: 0.8, round: true, role: (i === 3 ? 'pwr' : i === 4 ? 'gnd' : 'sig') as Pad['role'] };
      });
      if (kind === 'magic-eye') return { prefix: 'V', hl: size[0] / 2 + 0.3, hw: size[0] / 2 + 0.3, h: size[0] * 1.55, pads };
      return { prefix: 'V', hl: v.socket + 0.3, hw: v.socket + 0.3, h: v.h, pads };
    }
    case 'nixie': {
      // Size: the digit lit, and 1 for a tube read from the top. Twelve leads on a circle under the
      // bulb: the anode first, then a cathode for each digit and the decimal point.
      const N = NIXIES[size[1] ? 1 : 0];
      const pads: LocalPad[] = Array.from({ length: 12 }, (_, i) => {
        const t = (i / 12) * Math.PI * 2 - Math.PI / 2;
        return { a: Math.cos(t) * N.pinR, b: Math.sin(t) * N.pinR, ha: 0.6, hb: 0.6, round: true, role: (i ? 'sig' : 'pwr') as Pad['role'] };
      });
      return { prefix: 'N', hl: N.r + 0.3, hw: N.r + 0.3, h: N.h, pads };
    }
    case 'vfd': {
      // A flat glass envelope on two rows of wire leads, one row at each end.
      const pads: LocalPad[] = [];
      for (const side of [-1, 1]) for (const p of row(7, 2, 0, 0.6)) pads.push({ ...p, a: side * (VFD.hl + 1), b: p.a, out: [side, 0] });
      pads[0].role = 'gnd';
      pads[7].role = 'pwr';
      return { prefix: 'DS', hl: VFD.hl + 1.6, hw: VFD.hw + 0.3, h: VFD.h, pads };
    }
    case 'air-variable': {
      // The frame's four feet: the rotor's at −b, the stator's at +b. The shaft stands out towards +a.
      const pads: LocalPad[] = [];
      for (const a of [AIR_VARIABLE.a0 + 1, AIR_VARIABLE.a1 - 1]) for (const b of [-7.62, 7.62]) pads.push({ a, b, ha: 0.9, hb: 0.9, round: true, role: b < 0 ? 'gnd' : 'sig' });
      return { prefix: 'C', hl: AIR_VARIABLE.shaft + 0.3, hw: AIR_VARIABLE.hw + 0.3, h: AIR_VARIABLE.h, pads };
    }
    case 'core-memory': {
      // The plane's frame stands on a row of pins at each end.
      const c = coreMemory(size[0]);
      const n = Math.floor((c.half * 2 - 3) / 2.54) + 1;
      const pads: LocalPad[] = [];
      for (const side of [-1, 1]) for (const p of row(n, 2.54, 0, 0.75)) pads.push({ ...p, a: side * (c.half - 1.4), b: p.a, out: [side, 0] });
      pads[0].role = 'gnd';
      pads[n].role = 'pwr';
      return { prefix: 'U', hl: c.half + 0.3, hw: c.half + 0.3, h: c.h, pads };
    }
    case 'air-coil': {
      // A helix of bare wire lying along a, its two ends bent down into the board.
      const c = airCoil(size);
      return { prefix: 'L', hl: c.lead + 0.9, hw: c.r + 0.5, h: c.h, pads: two(c.lead + 0.9, c.r, 0.8, 0.8, c.lead, ['sig', 'sig'], true) };
    }
    case 'die': {
      // A bare die glued to the board, wire-bonded to a ring of fingers round it.
      const [S, n] = size;
      const e = S / 2 + 1.5, pads: LocalPad[] = [];
      const along = (k: number) => (k - (n - 1) / 2) * DIE_PITCH;
      for (let k = 0; k < n; k++) pads.push({ a: along(k), b: -e, ha: 0.16, hb: 0.45, role: 'sig', out: [0, -1] });
      for (let k = 0; k < n; k++) pads.push({ a: e, b: along(k), ha: 0.45, hb: 0.16, role: 'sig', out: [1, 0] });
      for (let k = 0; k < n; k++) pads.push({ a: -along(k), b: e, ha: 0.16, hb: 0.45, role: 'sig', out: [0, 1] });
      for (let k = 0; k < n; k++) pads.push({ a: -e, b: -along(k), ha: 0.45, hb: 0.16, role: 'sig', out: [-1, 0] });
      pads.forEach((p, i) => (p.role = roleOf(i, pads.length)));
      return { prefix: 'U', hl: e + 0.65, hw: e + 0.65, h: size[2] ? 1.5 : 0.45, pads };
    }
    case 'dekatron': {
      // Eight octal pins on a circle round the base's key; the anode, the guides and the cathodes' common.
      const pads: LocalPad[] = Array.from({ length: 8 }, (_, i) => {
        const t = (i / 8) * Math.PI * 2 + Math.PI / 8;
        return { a: Math.cos(t) * DEKATRON.pinR, b: Math.sin(t) * DEKATRON.pinR, ha: 0.9, hb: 0.9, round: true, role: (i === 0 ? 'pwr' : i === 4 ? 'gnd' : 'sig') as Pad['role'] };
      });
      return { prefix: 'V', hl: DEKATRON.socket + 0.3, hw: DEKATRON.socket + 0.3, h: DEKATRON.h, pads };
    }
    case 'relay': {
      // Size: its poles, one or two. The coil's pins at −a; each pole's normally closed, common and
      // normally open springs at +a, one row of pins under each pole.
      const R = RELAY, poles = size[0] === 2 ? 2 : 1;
      const pads: LocalPad[] = [{ a: -R.hl + 1.8, b: -3.81, ha: 0.8, hb: 0.8, round: true, role: 'pwr' }, { a: -R.hl + 1.8, b: 3.81, ha: 0.8, hb: 0.8, round: true, role: 'gnd' }];
      for (let j = 0; j < poles; j++) {
        const b = poles === 2 ? (j ? 3.175 : -3.175) : 0;
        for (let i = 0; i < 3; i++) pads.push({ a: R.hl - 3.1 - (2 - i) * R.pitch, b: poles === 2 ? b : i === 1 ? 1.27 : -1.27, ha: 0.75, hb: 0.75, round: true, role: 'sig' });
      }
      return { prefix: 'K', hl: R.hl + 0.3, hw: R.hw + 0.3, h: R.h, pads };
    }
    case 'crystal-detector': {
      // Two terminals through the base: one under the crystal's cup, one under the whisker's pillar.
      const D = DETECTOR;
      return { prefix: 'D', hl: D.hl + 0.3, hw: D.hw + 0.3, h: D.h, pads: [{ a: D.post, b: 0, ha: 0.9, hb: 0.9, round: true, role: 'sig' }, { a: D.cup, b: 0, ha: 0.9, hb: 0.9, round: true, role: 'sig' }] };
    }
    case 'ferrite-rod': {
      // Size: the rod's length and radius. Each clip on a peg; the tuned coil's and the coupling loop's ends beside the rod.
      const c = ferriteRod(size), side = c.r + 1.9;
      const pads: LocalPad[] = [-c.clip, c.clip].map((a) => ({ a, b: 0, ha: 0.8, hb: 0.8, round: true, role: 'nc' as Pad['role'] }));
      for (const a of [c.coil[0] + 1, c.coil[1] - 1]) pads.push({ a, b: side, ha: 0.75, hb: 0.75, round: true, role: 'sig' });
      for (const a of [c.loop[0] + 0.6, c.loop[1] - 0.6]) pads.push({ a, b: -side, ha: 0.75, hb: 0.75, round: true, role: 'sig' });
      return { prefix: 'L', hl: c.half + 0.3, hw: c.r + 2, h: c.h, pads };
    }
    case 'spiderweb-coil': {
      // The radius of the upright former, carried on two terminal feet.
      const r = size[0];
      return { prefix: 'L', hl: r + 0.4, hw: 2.4, h: 2 * r + 2, pads: row(2, r, 0, 0.85) };
    }
    case 'eprom': {
      // Wide ceramic DIP, numbered counter-clockwise from the pin-one end.
      const n = size[0] / 2;
      const pads = [...row(n, 2.54, -7.62, 0.85, 'sig', [0, -1]), ...row(n, 2.54, 7.62, 0.85, 'sig', [0, 1]).reverse()];
      pads[n - 1].role = 'gnd';
      pads[2 * n - 1].role = 'pwr';
      return { prefix: 'U', hl: n * 1.27 + 0.5, hw: 8.7, h: 4.6, pads };
    }
    case 'wafer-switch': {
      // Six solder tails per wafer, bent into two rows either side of the spindle.
      const decks = size[0], pads: LocalPad[] = [];
      for (let i = 0; i < decks; i++) {
        const a = (i - (decks - 1) / 2) * 7.62 - 2.54;
        for (const side of [-1, 1]) for (const pin of row(3, 2.54, side * 8.89, 0.75)) pads.push({ ...pin, a: a + pin.a });
      }
      return { prefix: 'SW', hl: (decks - 1) * 3.81 + 9, hw: 10, h: 16, pads };
    }
    case 'reed-switch': {
      const length = size[0];
      return { prefix: 'SW', hl: length / 2 + 4, hw: length * 0.11 + 0.4, h: length * 0.22 + 1.2, pads: row(2, length + 6, 0, 0.7) };
    }
    case 'humidity-sensor': {
      const length = size[0];
      return { prefix: 'C', hl: length / 2 + 0.3, hw: length * 0.32 + 0.3, h: 2.2, pads: row(2, length - 2, 0, 0.65) };
    }
    case 'filament-lamp': {
      const diameter = size[0];
      return { prefix: 'DS', hl: diameter / 2 + 0.3, hw: diameter / 2 + 0.3, h: diameter * 2.4, pads: row(2, diameter * 0.5, 0, 0.56) };
    }
    case 'pot-core': {
      const diameter = size[0];
      return { prefix: 'L', hl: diameter / 2 + 0.7, hw: diameter / 2 + 0.4, h: diameter * 0.76 + 1, pads: row(2, diameter * 0.56, 0, 0.85) };
    }
    case 'moving-meter':
      return { prefix: 'M', hl: size[0] / 2 + 0.3, hw: size[0] * 0.375 + 0.3, h: 7, pads: row(2, 10.16, -3.81, 0.85) };
    case 'flip-dot': {
      // Seven columns by five rows of discs. Size gives the pitch of the discs.
      const pads = [...row(6, 2.54, -5.08, 0.75, 'sig', [0, -1]), ...row(6, 2.54, 5.08, 0.75, 'sig', [0, 1])];
      pads[0].role = 'gnd';
      pads[6].role = 'pwr';
      return { prefix: 'DS', hl: 3.5 * size[0] + 1.5, hw: 2.5 * size[0] + 1.5, h: 5.5, pads };
    }
    case 'camera': {
      const half = size[0] / 2 + 0.3, b = size[0] === 14 ? 5.08 : 7.62;
      const pads = [...row(4, 2.54, -b, 0.7, 'sig', [0, -1]), ...row(4, 2.54, b, 0.7, 'sig', [0, 1])];
      pads[0].role = 'pwr';
      pads[3].role = 'gnd';
      return { prefix: 'CAM', hl: half, hw: half, h: size[0] * 0.8, pads };
    }
    case 'pir':
    case 'ultrasonic': {
      const d = size[0], pir = kind === 'pir';
      const pads = row(pir ? 3 : 4, 2.54, pir ? 0 : -d / 2, 0.75, 'sig', [0, -1]);
      pads[0].role = 'pwr';
      pads[pads.length - 1].role = 'gnd';
      if (pir) return { prefix: 'U', hl: d / 2 + 0.3, hw: d / 2 + 0.3, h: d * 0.65, pads };
      return { prefix: 'U', hl: d + 2.3, hw: d / 2 + 1.8, h: 4 + d * 0.65, pads };
    }
    case 'fan': {
      const half = size[0] / 2;
      const pads = row(3, 2.54, 1 - half, 0.75, 'sig', [0, -1]);
      pads[0].role = 'gnd';
      pads[1].role = 'pwr';
      return { prefix: 'M', hl: half + 0.4, hw: half + 0.4, h: size[0] * 0.32, pads };
    }
    case 'speaker':
      return { prefix: 'LS', hl: size[0] / 2 + 0.4, hw: size[0] / 2 + 0.4, h: size[0] * 0.32, pads: row(2, size[0] * 0.48, 0, 0.85) };
    case 'vibration-motor': {
      const d = size[0];
      const pads: LocalPad[] = row(2, 2.54, 0, 0.75).map(p => ({ ...p, a: -1.4 * d, b: p.a, out: [-1, 0] }));
      pads[0].role = 'gnd';
      pads[1].role = 'pwr';
      return { prefix: 'M', hl: d * 1.5 + 0.4, hw: d * 0.62 + 0.4, h: d * 1.25, pads };
    }
    case 'optical-encoder': {
      // The reader straddles the rim of the code wheel on the +a side.
      const r = size[0] / 2;
      const pads: LocalPad[] = row(4, 2.54, 0, 0.75).map(p => ({ ...p, a: r + 1.3, b: p.a, out: [1, 0] }));
      pads[0].role = 'pwr';
      pads[3].role = 'gnd';
      return { prefix: 'ENC', hl: r + 2.8, hw: r + 0.4, h: 8.4, pads };
    }
    case 'transformer': {
      // The primary and centre-tapped secondary emerge on opposite sides of the bobbin.
      const d = size[0], b = d === 18 ? 5.08 : 7.62;
      const pads = [...row(2, 10.16, -b, 0.85, 'sig', [0, -1]), ...row(3, 5.08, b, 0.85, 'sig', [0, 1])];
      return { prefix: 'T', hl: d / 2 + 0.4, hw: d * 0.38 + 0.4, h: d * 0.68, pads };
    }
    case 'spring-tank': {
      // A coil at either end of the tray, each with a signal and a return.
      const pads: LocalPad[] = [];
      for (const side of [-1, 1]) for (const b of [-2.54, 2.54])
        pads.push({ a: side * (size[0] / 2 - 3), b, ha: 0.8, hb: 0.8, round: true, role: b < 0 ? 'sig' : 'gnd', out: [side, 0] });
      return { prefix: 'DL', hl: size[0] / 2 + 0.4, hw: 7.4, h: 6.4, pads };
    }
    case 'tp':
      return { prefix: 'TP', hl: size[0] / 2 + 0.3, hw: size[0] / 2 + 0.3, h: 0, pads: [{ a: 0, b: 0, ha: size[0] / 2, hb: size[0] / 2, round: true, role: 'sig' }] };
    default:
      throw new Error(`Unknown part kind ${kind}`);
  }
}
