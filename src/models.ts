/**
 * The parts as solids: bodies, leads, pins, cans, heat sinks and the openings of connectors, in
 * the drawing's style: outlines in linework, dark package tops hatched in the package pen,
 * sides that have their backs to the sun shaded. Sizes follow `footprints.ts`.
 */
import { axes, type Part } from './board';
import { AIR_VARIABLE, airCoil, CELLS, coreMemory, DEKATRON, DETECTOR, DIE_PITCH, DIP_SEAT, ferriteRod, footprint, KNOB_R, LED, NIXIES, RELAY, RES, to92Ring, VALVES, VFD, ZIF_SHIFT, zifHalf, type LocalPad } from './footprints';
import { letter, measure } from './lettering';
import { markingOf, type Marking } from './markings';
import { LOD, shows, spaced } from './lod';
import { hash } from './rng';
import { corners } from './route';
import { COPPER, LINEWORK, SHADOWS, TOPS, type LayerId } from './settings';
import { at, chamfered, circle, cylinder, facing, hatchFace, newSolid, prism, rect, rounded, segments, shadeRound, type Build, type Solid } from './solid';

/** Spacing of the hatching on dark package tops, mm on paper. */
export const TOP_MM = 0.6;
/** Sheet angle of package-top hatching, degrees. */
const TOP_ANGLE = 152;

/** A part's own frame on the board: its centre, length direction and across direction. */
type Frame = { x: number; y: number; ux: number; uy: number; vx: number; vy: number };

function frameOf(p: Part): Frame {
  const [ux, uy, vx, vy] = axes(p.rot);
  return { x: p.x, y: p.y, ux, uy, vx, vy };
}

const X = (f: Frame, a: number, b: number) => f.x + f.ux * a + f.vx * b;
const Y = (f: Frame, a: number, b: number) => f.y + f.uy * a + f.vy * b;
/** A point of the part's frame in board mm, at height z. */
const P3 = (f: Frame, a: number, b: number, z: number) => [X(f, a, b), Y(f, a, b), z];
/** A rectangle of the part's frame, counter-clockwise on the board. */
const box = (f: Frame, a: number, b: number, hl: number, hw: number) => rect(X(f, a, b), Y(f, a, b), f.ux, f.uy, hl, hw);

/** How dark the part being made should be, 0 to 1: its block's fill where it stands. */
let tone = 0.5;

/** Hatch a dark top, leaving holes for what is marked on it: the darker its block should be, the closer. */
function darkTop(B: Build, ring: number[], z: number, out: Solid, holes: number[][] = [], gap = TOP_MM): void {
  if (!B.set.topHatch) return;
  hatchFace(B, at(ring, z), TOP_ANGLE, B.cam.gap(gap * (1.6 - 0.7 * tone)), TOPS, out, 'tops', holes.map((h) => at(h, z)));
}

/** Lines on a part, filed under a layer. */
function lines(out: Solid, layer: LayerId, pen: number, list: number[][], closed = false): void {
  for (const pts of list) out.lines.push({ pen, pts, layer, closed });
}

/**
 * Gull-wing leads from the body's side out to each pad: two edges and a toe for each, or a
 * band along each row where single leads would close up on paper. `edge` is the body's half
 * size along a and b, `zl` the height the leads leave the body at, `floor` the height their toes rest on.
 */
function leads(B: Build, f: Frame, pads: LocalPad[], edge: [number, number], zl: number, out: Solid, pitch: number, drop = false, floor = 0): void {
  if (!B.set.leads) return;
  const single = shows(B.cam, LOD.lead, pitch);
  const rows = new Map<string, LocalPad[]>();
  for (const p of pads) {
    if (!p.out) continue;
    const key = `${p.out[0]},${p.out[1]}`;
    rows.set(key, [...(rows.get(key) ?? []), p]);
  }
  for (const [key, list] of rows) {
    const [oa, ob] = key.split(',').map(Number);
    // Where the row leaves the body, and where its toes are.
    const e0 = oa ? edge[0] : edge[1];
    const pos = (p: LocalPad) => (oa ? p.a * oa : p.b * ob);
    const along = (p: LocalPad) => (oa ? p.b : p.a);
    const half = (p: LocalPad) => (oa ? p.ha : p.hb);
    const width = (p: LocalPad) => Math.min(0.5, (oa ? p.hb : p.ha) * 1.4);
    const pt = (s: number, t: number, z: number) => (oa ? P3(f, s * oa, t, z) : P3(f, t, s * ob, z));
    if (!single) {
      const ts = list.map(along);
      const t0 = Math.min(...ts) - width(list[0]) / 2, t1 = Math.max(...ts) + width(list[0]) / 2;
      const toe = pos(list[0]) + half(list[0]) * 0.6;
      lines(out, 'leads', LINEWORK, [[...pt(e0, t0, zl), ...pt(e0 + 0.25, t0, zl), ...pt(drop ? toe : e0 + 0.5, t0, floor + 0.05), ...pt(toe, t0, floor + 0.05), ...pt(toe, t1, floor + 0.05), ...pt(drop ? toe : e0 + 0.5, t1, floor + 0.05), ...pt(e0 + 0.25, t1, zl), ...pt(e0, t1, zl)], [...pt(e0 + 0.25, t0, zl), ...pt(e0 + 0.25, t1, zl)]]);
      continue;
    }
    for (const p of list) {
      const t = along(p), w = width(p) / 2;
      const toe = pos(p) + half(p) * 0.6;
      const knee = drop ? toe : e0 + 0.45;
      const side = (d: number) => [...pt(e0, t + d, zl), ...pt(e0 + 0.2, t + d, zl), ...pt(knee, t + d, floor + 0.06), ...pt(toe, t + d, floor + 0.06)];
      lines(out, 'leads', LINEWORK, [side(-w), side(w), [...pt(toe, t - w, floor + 0.06), ...pt(toe, t + w, floor + 0.06)], [...pt(e0 + 0.2, t - w, zl), ...pt(e0 + 0.2, t + w, zl)]]);
    }
  }
}

/** A moulded package body: a lower block and a slightly smaller top above its parting line, its top hatched dark and marked. */
function moulded(B: Build, f: Frame, hl: number, hw: number, z0: number, H: number, out: Solid, p: Part, dark = true): number[] {
  const k = B.set.heightScale;
  const zm = z0 + (H - z0) * 0.45;
  const inset = Math.min(0.18, hl * 0.06, hw * 0.06);
  prism(B, box(f, 0, 0, hl, hw), z0 * k, zm * k, { pen: LINEWORK }, out);
  const top = box(f, 0, 0, hl - inset, hw - inset);
  prism(B, top, zm * k, H * k, { pen: LINEWORK }, out);
  const holes: number[][] = [];
  // Pin one's dimple.
  const r = Math.min(hl, hw) * 0.14;
  const da = -hl + inset + r * 2, db = -hw + inset + r * 2;
  if (shows(B.cam, LOD.pinOne, r * 2)) {
    const dot = circle(X(f, da, db), Y(f, da, db), r, segments(B, r));
    out.lines.push({ pen: LINEWORK, pts: at(dot, H * k + 0.001), closed: true, layer: 'tops' });
    holes.push(dot);
  }
  // A heat sink hides the top, and a DIP marks its own round its notch.
  if (dark && !(p.sink && B.set.heatsinks)) {
    const window = print(B, topPlate(B, f, 0, 0, hl - inset, hw - inset, H * k, [[da, db, r * 1.25]]), markingOf(p, B.set.seed), out, p.seed);
    if (window) holes.push(window);
  }
  if (dark) darkTop(B, top, H * k, out, holes);
  return top;
}

/**
 * A flat face to print on: its centre, reading and up directions (board mm, unit vectors), its
 * half extents along them, and round places to keep clear, such as pin one's dimple, as (s, t, r).
 */
type Plate = { o: number[]; r: number[]; u: number[]; hs: number; ht: number; keep: number[][] };

/** Line spacing of package lettering, in cap heights, and its letter spacing, in glyph units. */
const LEAD = 1.55, TRACK = 0.4;
/** A salt for how soon a part's lower lines drop out as the zoom falls. */
const FADE_SALT = 8839;

/**
 * The plate on a package top `hl` by `hw` about (a, b) of its frame at height z, reading along
 * whichever of its sides runs most nearly left to right on the sheet: the longer side, or any
 * side of a square one. `keep` is in the part's frame, as (a, b, r).
 */
function topPlate(B: Build, f: Frame, a0: number, b0: number, hl: number, hw: number, z: number, keep: number[][] = []): Plate {
  const square = Math.abs(hl - hw) < 0.05 * Math.max(hl, hw);
  const dirs = square ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : hl > hw ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]];
  let best = dirs[0], most = -Infinity;
  for (const d of dirs) {
    const vx = f.ux * d[0] + f.vx * d[1], vy = f.uy * d[0] + f.vy * d[1];
    // Left to right on the sheet; where it runs up the sheet, from the bottom up, as drawings letter.
    const along = B.cam.cb * vx - B.cam.sb * vy + 0.01 * (B.cam.sb * vx + B.cam.cb * vy);
    if (along > most + 1e-9) [best, most] = [d, along];
  }
  const [ra, rb] = best;
  const r = [f.ux * ra + f.vx * rb, f.uy * ra + f.vy * rb, 0];
  return {
    o: P3(f, a0, b0, z + 0.001), r, u: [-r[1], r[0], 0], hs: ra ? hl : hw, ht: ra ? hw : hl,
    keep: keep.map(([a, b, rad]) => [(a - a0) * ra + (b - b0) * rb, -(a - a0) * rb + (b - b0) * ra, rad]),
  };
}

/**
 * The plate on an upright face of a body, from (a0, b) to (a1, b) of its frame and from z0 to z1,
 * facing out towards −b, reading along +a with its letters standing up.
 */
function sidePlate(f: Frame, a0: number, a1: number, b: number, z0: number, z1: number): Plate {
  return { o: P3(f, (a0 + a1) / 2, b - 0.001, (z0 + z1) / 2), r: [f.ux, f.uy, 0], u: [0, 0, 1], hs: (a1 - a0) / 2, ht: (z1 - z0) / 2, keep: [] };
}

type Fit = { lines: string[]; h: number; logo: boolean; w: number };

/** Lay out the first `L` lines of a marking on a plate, with the logo beside them or not; null if they don't fit near cap height `hn`. */
function fitLines(plate: Plate, mk: Marking, L: number, hn: number, logo: boolean): Fit | null {
  const margin = 0.35 * hn;
  const W = 2 * plate.hs - 2 * margin, H = 2 * plate.ht - 2 * margin;
  // The logo stands as tall as the first two lines, with half a cap height before the text.
  const wl = logo ? 1 + LEAD + 0.5 : 0;
  let h = Math.min(hn, H / (1 + LEAD * (L - 1)));
  const lines: string[] = [];
  for (const spellings of mk.lines.slice(0, L)) {
    const fits = spellings.find((t) => (measure(t, 1, TRACK) + wl) * h <= W);
    const t = fits ?? spellings[spellings.length - 1];
    if (!fits) h = W / (measure(t, 1, TRACK) + wl);
    lines.push(t);
  }
  // Real markings keep to their size and leave lines off before they crowd.
  if (h < hn * 0.7) return null;
  const w = wl * h + Math.max(...lines.map((t) => measure(t, h, TRACK)));
  // The letters themselves keep clear; the hatching's window round them may run past.
  const bw = w / 2 + 0.15 * h, bh = (h * (1 + LEAD * (L - 1))) / 2 + 0.15 * h;
  for (const [s, t, r] of plate.keep) {
    const ds = Math.max(Math.abs(s) - bw, 0), dt = Math.max(Math.abs(t) - bh, 0);
    if (ds * ds + dt * dt < r * r) return null;
  }
  return { lines, h, logo, w };
}

/**
 * Print a marking on a plate: as many of its lines as fit near the package's own cap height and
 * are big enough on paper, the lower ones dropping out first as the zoom falls, centred, with the
 * maker's logo beside the first two. Returns the window round it on the board, which a dark top's
 * hatching leaves clear, or null if nothing shows.
 */
function print(B: Build, plate: Plate, mk: Marking | null, out: Solid, seed: number, scale = 1): number[] | null {
  if (!mk || !B.set.topHatch) return null;
  const hn = Math.min(1.5, Math.max(0.35, 0.33 * Math.sqrt(2 * Math.min(plate.hs, plate.ht)))) * scale;
  const fade = 0.15 + 0.2 * hash(seed, FADE_SALT);
  // How much the view shortens the letters' height: a little on a top, a lot on an upright face seen from high up.
  const { cb, sb, sa, ca } = B.cam, [ux, uy, uz] = plate.u;
  const squash = Math.hypot(cb * ux - sb * uy, (ux * sb + uy * cb) * sa + uz * ca);
  for (let L = mk.lines.length; L >= 1; L--) {
    const fit = (L >= 2 && mk.logo && fitLines(plate, mk, L, hn, true)) || fitLines(plate, mk, L, hn, false);
    if (!fit || !shows(B.cam, LOD.marking, fit.h * squash, Math.min(0.95, fade + 0.2 * (L - 1)))) continue;
    const { h, w } = fit;
    const { o, r, u } = plate;
    const P = (s: number, t: number) => [o[0] + s * r[0] + t * u[0], o[1] + s * r[1] + t * u[1], o[2] + s * r[2] + t * u[2]];
    const top = (h * (1 + LEAD * (L - 1))) / 2;
    const x0 = fit.logo ? -w / 2 + (1 + LEAD + 0.5) * h : 0;
    fit.lines.forEach((line, i) => {
      for (const st of letter(line, x0, -(top - h - i * LEAD * h), { h, align: fit.logo ? 'left' : 'center', track: TRACK })) {
        const pts: number[] = [];
        for (let j = 0; j < st.length; j += 2) pts.push(...P(st[j], -st[j + 1]));
        out.lines.push({ pen: TOPS, pts, layer: 'tops' });
      }
    });
    if (fit.logo && mk.logo) {
      const g = (1 + LEAD) * h;
      for (const st of mk.logo) {
        const pts: number[] = [];
        for (let j = 0; j < st.length; j += 2) pts.push(...P(-w / 2 + st[j] * g, top - st[j + 1] * g));
        out.lines.push({ pen: TOPS, pts, layer: 'tops' });
      }
    }
    const bw = Math.min(plate.hs, w / 2 + 0.4 * h), bh = Math.min(plate.ht, top + 0.35 * h);
    return [[-bw, -bh], [bw, -bh], [bw, bh], [-bw, bh]].flatMap(([s, t]) => P(s, t).slice(0, 2));
  }
  return null;
}

/** A fixed marking, for parts whose print is always the same. */
const plain = (text: string): Marking => ({ lines: [[text]], logo: null });

/** A finned heat sink standing on a package top: a base plate and fins along the part. */
function heatSink(B: Build, f: Frame, hl: number, hw: number, z: number, out: Solid, seed: number): void {
  const k = B.set.heightScale;
  const sink = newSolid('heatsinks');
  const base = z + 1.4 * k;
  const top = base + (6 + 5 * hash(seed, 31)) * k;
  prism(B, box(f, 0, 0, hl, hw), z, base, { pen: LINEWORK, layer: 'heatsinks' }, sink);
  const fin = 0.8;
  const n = Math.max(3, Math.round((hw * 2) / 2.2));
  const gap = (hw * 2 - fin) / (n - 1);
  if (!shows(B.cam, LOD.fin, gap - fin)) {
    prism(B, box(f, 0, 0, hl, hw), base, top, { pen: LINEWORK, layer: 'heatsinks' }, sink);
    for (let i = 1; i < n - 1; i++) {
      const b = -hw + fin / 2 + i * gap;
      sink.lines.push({ pen: LINEWORK, layer: 'heatsinks', pts: [...P3(f, -hl, b, top), ...P3(f, hl, b, top)] });
    }
  } else {
    for (let i = 0; i < n; i++) prism(B, box(f, 0, -hw + fin / 2 + i * gap, hl, fin / 2), base, top, { pen: LINEWORK, layer: 'heatsinks' }, sink);
  }
  out.faces.push(...sink.faces);
  out.lines.push(...sink.lines);
  out.flats.push(...sink.flats);
  out.casts.push({ ring: box(f, 0, 0, hl, hw), h: top });
}

/**
 * A cylinder lying along the part's length at height zc: faces towards the viewer go into the
 * depth buffer, its outline is where they turn away, and both rims are drawn (the far one hides).
 */
function lying(B: Build, f: Frame, a0: number, a1: number, r: number, zc: number, out: Solid, pen = LINEWORK, layer: LayerId = 'parts', zScale = 1): void {
  const { cam } = B;
  const n = segments(B, r);
  const view = [cam.sb * cam.ca, cam.cb * cam.ca, -cam.sa];
  const ring = (a: number) => {
    const pts: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      pts.push(...P3(f, a, Math.cos(t) * r, zc + Math.sin(t) * r * zScale));
    }
    return pts;
  };
  const A = ring(a0), Bn = ring(a1);
  const front: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * Math.PI * 2;
    const nb = Math.cos(t), nz = Math.sin(t);
    front.push((f.vx * nb * view[0] + f.vy * nb * view[1]) * zScale + nz * view[2] < 0);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (front[i]) out.faces.push([[A[i * 3], A[i * 3 + 1], A[i * 3 + 2], A[j * 3], A[j * 3 + 1], A[j * 3 + 2], Bn[j * 3], Bn[j * 3 + 1], Bn[j * 3 + 2], Bn[i * 3], Bn[i * 3 + 1], Bn[i * 3 + 2]]]);
    if (front[i] !== front[(i - 1 + n) % n]) out.lines.push({ pen, layer, pts: [A[i * 3], A[i * 3 + 1], A[i * 3 + 2], Bn[i * 3], Bn[i * 3 + 1], Bn[i * 3 + 2]] });
  }
  for (const [cap, sign] of [[A, -1], [Bn, 1]] as const) {
    if ((f.ux * view[0] + f.uy * view[1]) * sign < 0) out.faces.push([cap]);
    out.lines.push({ pen, layer, pts: cap, closed: true });
  }
  out.casts.push({ ring: box(f, (a0 + a1) / 2, 0, (a1 - a0) / 2, r), h: zc + r * zScale });
}

/** A ring round a lying cylinder at `a`, such as a colour band; its far side hides behind the body. */
function band(B: Build, f: Frame, a: number, r: number, zc: number, out: Solid): void {
  const n = segments(B, r);
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(...P3(f, a, Math.cos(t) * (r + 0.02), zc + Math.sin(t) * (r + 0.02)));
  }
  out.lines.push({ pen: TOPS, pts, closed: true, layer: 'tops' });
}

/** Dark hatching on a lying cylinder: lines along it round the half that faces the viewer, the far ones hidden by the body. */
function lyingDark(B: Build, f: Frame, a0: number, a1: number, r: number, zc: number, out: Solid): void {
  if (!B.set.topHatch) return;
  const step = Math.max(0.12, B.cam.gap(TOP_MM * (1.6 - 0.7 * tone)) / B.cam.s / r);
  const n = Math.max(6, Math.ceil((Math.PI * 2) / step));
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2, b = Math.cos(t) * (r + 0.02), z = zc + Math.sin(t) * (r + 0.02);
    out.lines.push({ pen: TOPS, layer: 'tops', pts: [...P3(f, a0, b, z), ...P3(f, a1, b, z)] });
  }
}

/** A knob on a shaft: a skirt, a knurled grip and a dark cap with a white pointer line. */
function knob(B: Build, cx: number, cy: number, z0: number, z1: number, out: Solid, f: Frame): void {
  const k = B.set.heightScale, zs = z0 + 1.2 * k, r = KNOB_R * 0.82;
  cylinder(B, cx, cy, KNOB_R, z0, zs, { pen: LINEWORK }, out);
  cylinder(B, cx, cy, r, zs, z1, { pen: LINEWORK }, out);
  if (shows(B.cam, LOD.fin, 1.2))
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * Math.PI * 2;
      const x = cx + Math.cos(t) * (r + 0.01), y = cy + Math.sin(t) * (r + 0.01);
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts: [x, y, zs, x, y, z1 - 0.8 * k] });
    }
  const g: Frame = { ...f, x: cx, y: cy };
  const pointer = box(g, -r * 0.45, 0, r * 0.4, 0.3);
  lines(out, 'tops', LINEWORK, [at(pointer, z1 + 0.001)], true);
  darkTop(B, circle(cx, cy, r, segments(B, r)), z1, out, [pointer]);
}

/** Lines on the face of a connector that opens towards +a, as (b, z) outlines on its front at `a`. */
function mouth(out: Solid, f: Frame, a: number, outlines: number[][], closed = true): void {
  for (const o of outlines) {
    const pts: number[] = [];
    for (let i = 0; i < o.length; i += 2) pts.push(...P3(f, a + 0.01, o[i], o[i + 1]));
    out.lines.push({ pen: LINEWORK, pts, closed, layer: 'connectors' });
  }
}

/** A rectangle in (b, z), for openings. */
const opening = (b0: number, b1: number, z0: number, z1: number) => [b0, z0, b1, z0, b1, z1, b0, z1];
/** A stadium in (b, z): a slot with round ends, for USB-C. */
function stadium(hb: number, z0: number, z1: number): number[] {
  const r = (z1 - z0) / 2, zc = (z0 + z1) / 2, out: number[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = -Math.PI / 2 + (i / 8) * Math.PI;
    out.push(hb - r + Math.cos(t) * r, zc + Math.sin(t) * r);
  }
  for (let i = 0; i <= 8; i++) {
    const t = Math.PI / 2 + (i / 8) * Math.PI;
    out.push(-hb + r + Math.cos(t) * r, zc + Math.sin(t) * r);
  }
  return out;
}
/** A circle in (b, z) about (b, z). */
function round2(b: number, z: number, r: number, n = 20): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(b + Math.cos((i / n) * Math.PI * 2) * r, z + Math.sin((i / n) * Math.PI * 2) * r);
  return out;
}

/** Legs of a through-hole part: straight down from `z` to the board at each pad. */
function legs(B: Build, f: Frame, pads: LocalPad[], z: number, out: Solid): void {
  if (!B.set.leads) return;
  for (const p of pads) out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, p.a, p.b, z), ...P3(f, p.a, p.b, 0)] });
}

/** Close a lid around its openings, with a floor and inner walls beneath each one. */
function recessedLid(rim: number[], openings: number[][], z: number, floor: number, layer: LayerId, out: Solid): void {
  const top = at(rim, z);
  out.faces.push([top, ...openings.map((ring) => at(ring, z))]);
  lines(out, layer, LINEWORK, [top], true);
  for (const ring of openings) {
    const bottom = at(ring, floor);
    if (floor > 0) out.faces.push([bottom]);
    lines(out, layer, LINEWORK, [at(ring, z), bottom], true);
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const ax = ring[i], ay = ring[i + 1], bx = ring[j], by = ring[j + 1];
      out.faces.push([[ax, ay, z, bx, by, z, bx, by, floor, ax, ay, floor]]);
    }
  }
}

/** A body standing on wire leads casts its sides as well as its lid onto the board. */
function leadedBody(B: Build, f: Frame, pads: LocalPad[], body: number[], z0: number, z1: number, out: Solid): void {
  prism(B, body, z0, z1, { pen: LINEWORK, cast: false }, out);
  if (B.set.shadows) {
    const shade = out.shade ??= [];
    shade.push([at(body, z1)]);
    for (let i = 0; i < body.length; i += 2) {
      const j = (i + 2) % body.length;
      const ax = body[i], ay = body[i + 1], bx = body[j], by = body[j + 1];
      shade.push([[ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z1]]);
    }
  }
  legs(B, f, pads, z0, out);
}

/** The direction the camera looks in, in board mm: from the viewer into the scene. */
function viewOf(B: Build): [number, number, number] {
  const { cam } = B;
  return [cam.sb * cam.ca, cam.cb * cam.ca, -cam.sa];
}

/**
 * A round rod from `p0` to `p1` (board mm, heights already scaled) at any slant, tapering from
 * `r0` to `r1`: the half towards the viewer goes into the depth buffer, its outline runs along
 * both sides and round its far end, and its shadow is the band it covers.
 */
function rod(B: Build, p0: number[], p1: number[], r0: number, r1: number, out: Solid, layer: LayerId = 'parts'): void {
  const view = viewOf(B);
  let [dx, dy, dz] = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;
  [dx, dy, dz] = [dx / len, dy / len, dz / len];
  // Across the rod and the line of sight, so the outline runs along ±e1.
  let e1 = [dy * view[2] - dz * view[1], dz * view[0] - dx * view[2], dx * view[1] - dy * view[0]];
  if (Math.hypot(e1[0], e1[1], e1[2]) < 1e-6) e1 = [-dy, dx, 0];
  const m1 = Math.hypot(e1[0], e1[1], e1[2]) || 1;
  e1 = e1.map((v) => v / m1);
  const e2 = [dy * e1[2] - dz * e1[1], dz * e1[0] - dx * e1[2], dx * e1[1] - dy * e1[0]];
  const n = segments(B, Math.max(r0, r1));
  const ring = (c: number[], r: number, t: number) => [0, 1, 2].map((i) => c[i] + r * (Math.cos(t) * e1[i] + Math.sin(t) * e2[i]));
  const A: number[] = [], Bn: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    A.push(...ring(p0, r0, t));
    Bn.push(...ring(p1, r1, t));
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, t = ((i + 0.5) / n) * Math.PI * 2;
    const nv = [0, 1, 2].reduce((sum, c) => sum + (Math.cos(t) * e1[c] + Math.sin(t) * e2[c]) * view[c], 0);
    if (nv < 0) out.faces.push([[...A.slice(i * 3, i * 3 + 3), ...A.slice(j * 3, j * 3 + 3), ...Bn.slice(j * 3, j * 3 + 3), ...Bn.slice(i * 3, i * 3 + 3)]]);
  }
  for (const sgn of [1, -1]) out.lines.push({ pen: LINEWORK, layer, pts: [...ring(p0, r0, sgn > 0 ? 0 : Math.PI), ...ring(p1, r1, sgn > 0 ? 0 : Math.PI)] });
  if (dx * view[0] + dy * view[1] + dz * view[2] < 0) out.faces.push([Bn]);
  out.lines.push({ pen: LINEWORK, layer, pts: Bn, closed: true });
  if (B.set.shadows) (out.shade ??= []).push([[...ring(p0, r0, 0), ...ring(p1, r1, 0), ...ring(p1, r1, Math.PI), ...ring(p0, r0, Math.PI)]]);
}

/**
 * A dome over an upright round top at height `z`: radius `r`, height `h`. Its faces go into the
 * depth buffer and its outline is drawn where it turns away from the viewer, from rim to rim.
 */
function dome(B: Build, cx: number, cy: number, r: number, z: number, h: number, out: Solid, layer: LayerId = 'parts'): void {
  const n = segments(B, r), m = 4;
  const pt = (t: number, phi: number) => [cx + r * Math.cos(phi) * Math.cos(t), cy + r * Math.cos(phi) * Math.sin(t), z + h * Math.sin(phi)];
  for (let j = 0; j < m; j++) {
    const f0 = (j / m) * (Math.PI / 2), f1 = ((j + 1) / m) * (Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
      out.faces.push([j === m - 1 ? [...pt(t0, f0), ...pt(t1, f0), ...pt(0, f1)] : [...pt(t0, f0), ...pt(t1, f0), ...pt(t1, f1), ...pt(t0, f1)]]);
    }
  }
  // The outline is the half of a great circle of the unit sphere square to the view, stretched to the dome.
  const v = viewOf(B);
  const w = [v[0] / r, v[1] / r, v[2] / h];
  let a = [w[1], -w[0], 0];
  const ma = Math.hypot(a[0], a[1]) || 1;
  a = [a[0] / ma, a[1] / ma, 0];
  let b = [w[1] * a[2] - w[2] * a[1], w[2] * a[0] - w[0] * a[2], w[0] * a[1] - w[1] * a[0]];
  const mb = Math.hypot(b[0], b[1], b[2]) || 1;
  b = b.map((c) => (c / mb) * (b[2] < 0 ? -1 : 1));
  const pts: number[] = [];
  for (let i = 0; i <= n / 2; i++) {
    const s = (i / Math.floor(n / 2)) * Math.PI;
    const u = [0, 1, 2].map((c) => Math.cos(s) * a[c] + Math.sin(s) * b[c]);
    pts.push(cx + r * 1.003 * u[0], cy + r * 1.003 * u[1], z + h * 1.003 * Math.max(0, u[2]));
  }
  out.lines.push({ pen: LINEWORK, layer, pts });
}

/** A DIP socket `hl` long: two rails under the rows of legs with a contact in each, joined at the ends. */
function dipSocket(B: Build, f: Frame, hl: number, pads: LocalPad[], out: Solid): void {
  const z = DIP_SEAT * B.set.heightScale;
  const holes = shows(B.cam, LOD.pin, 2.54) ? pads.map((pad) => circle(X(f, pad.a, pad.b), Y(f, pad.a, pad.b), 0.45, 10)) : [];
  for (const side of [-1, 1]) {
    const rail = box(f, 0, side * 3.81, hl, 1.25);
    prism(B, rail, 0, z, { pen: LINEWORK }, out);
    const mine = holes.filter((_, i) => pads[i].b * side > 0);
    lines(out, 'parts', LINEWORK, mine.map((h) => at(h, z + 0.001)), true);
    darkTop(B, rail, z, out, mine);
  }
  for (const sgn of [-1, 1]) prism(B, box(f, sgn * (hl - 0.6), 0, 0.6, 2.56), 0, z * 0.8, { pen: LINEWORK }, out);
}

/** A DIP's top: the notch at pin one's end, its lettering and the dark hatching round them. */
function dipTop(B: Build, f: Frame, hl: number, hw: number, H: number, p: Part, out: Solid): void {
  const k = B.set.heightScale;
  const top = box(f, 0, 0, hl - 0.18, hw - 0.18);
  const notch: number[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = -Math.PI / 2 + (i / 8) * Math.PI;
    notch.push(X(f, -hl + 0.18 + Math.cos(t) * 0.8, Math.sin(t) * 0.8), Y(f, -hl + 0.18 + Math.cos(t) * 0.8, Math.sin(t) * 0.8));
  }
  out.lines.push({ pen: LINEWORK, layer: 'parts', pts: at(notch, H * k + 0.001) });
  // DIPs were lettered large, clear of the notch.
  const window = print(B, topPlate(B, f, 0, 0, hl - 0.18, hw - 0.18, H * k, [[-hl + 0.18, 0, 1]]), markingOf(p, B.set.seed), out, p.seed, 1.3);
  darkTop(B, top, H * k, out, window ? [notch, window] : [notch]);
}

/** Keep only the lines of what `make` builds: glass, whose outline is drawn but which hides nothing and casts no shadow. */
function glassy(out: Solid, make: (s: Solid) => void): void {
  const s = newSolid('parts');
  make(s);
  for (const l of s.lines) if (l.pen !== SHADOWS) out.lines.push(l);
}

/** Level directions on the board: across the sheet left to right, and towards the viewer. */
function facingAxes(B: Build): [[number, number], [number, number]] {
  const { cb, sb } = B.cam;
  return [[cb, -sb], [-sb, -cb]];
}

/** Two short upright strokes where an upright glass surface catches the light, on the sun's side of the front. */
function glint(B: Build, cx: number, cy: number, r: number, z0: number, z1: number, out: Solid): void {
  if (!shows(B.cam, LOD.crease, r)) return;
  const [, w] = facingAxes(B);
  const side = w[0] * -B.sun[1] + w[1] * B.sun[0] > 0 ? 1 : -1;
  for (const [t, f0, f1] of [[0.62, 0.22, 0.78], [0.82, 0.3, 0.6]]) {
    const c = Math.cos(t * side), s = Math.sin(t * side);
    const x = cx + (w[0] * c - w[1] * s) * r * 1.003, y = cy + (w[0] * s + w[1] * c) * r * 1.003;
    out.lines.push({ pen: LINEWORK, layer: 'parts', pts: [x, y, z0 + (z1 - z0) * f0, x, y, z0 + (z1 - z0) * f1] });
  }
}

/**
 * An upright glass bulb of radius `r` from `z0`, its straight side up to `z1` and a dome `hd` high
 * on that. It is clear: only its outline is drawn. Above `zf` its far side is silvered by the
 * getter, opaque and dark, so what stands inside shows against it. The glass narrows to a sealed pip.
 */
function bulb(B: Build, cx: number, cy: number, r: number, z0: number, z1: number, hd: number, zf: number | null, out: Solid): void {
  const n = segments(B, r), ring = circle(cx, cy, r, n);
  glassy(out, (s) => prism(B, ring, z0, z1, { pen: LINEWORK, top: false, shade: false, cast: false }, s));
  glassy(out, (s) => dome(B, cx, cy, r, z1, hd, s));
  if (zf !== null) {
    // A patch on the far side, a little more than half way round, reaching part way up the dome.
    const [, w] = facingAxes(B);
    const back = Math.atan2(-w[1], -w[0]), span = 0.5 * Math.PI, m = Math.max(6, Math.ceil((n * span) / Math.PI));
    const P = (t: number, phi: number, rr = r) => [cx + Math.cos(t) * rr * Math.cos(phi), cy + Math.sin(t) * rr * Math.cos(phi), phi ? z1 + hd * Math.sin(phi) : z1];
    const tops = [0, 0.35, 0.7].map((f) => f * (Math.PI / 2));
    for (let i = 0; i < m; i++) {
      const t0 = back - span + (2 * span * i) / m, t1 = back - span + (2 * span * (i + 1)) / m;
      out.faces.push([[...P(t0, 0).slice(0, 2), zf, ...P(t1, 0).slice(0, 2), zf, ...P(t1, 0), ...P(t0, 0)]]);
      for (let j = 0; j + 1 < tops.length; j++) out.faces.push([[...P(t0, tops[j]), ...P(t1, tops[j]), ...P(t1, tops[j + 1]), ...P(t0, tops[j + 1])]]);
    }
    if (B.set.topHatch) {
      // Upright strokes over the inside of the far wall, running on up the dome, their ends ragged as a flash is.
      const step = Math.max(0.06, B.cam.gap(TOP_MM * (2 - 0.7 * tone)) / B.cam.s / r);
      const k = Math.floor((2 * span) / step);
      for (let i = 1; i < k; i++) {
        const t = back - span + i * step, edge = 1 - Math.abs(i / k - 0.5) * 2;
        const lift = tops[2] * Math.min(1, edge * 2.5) * (0.8 + 0.2 * hash(i, 5743));
        const pts = [...P(t, 0, r - 0.03).slice(0, 2), zf + (z1 - zf) * 0.5 * (1 - Math.min(1, edge * 2.5))];
        for (let j = 0; j <= 4; j++) pts.push(...P(t, (j / 4) * lift, r - 0.03));
        out.lines.push({ pen: TOPS, layer: 'tops', pts });
      }
    }
  }
  glint(B, cx, cy, r, z0, z1, out);
  const top = z1 + hd, k = B.set.heightScale;
  rod(B, [cx, cy, top - 0.2 * k], [cx, cy, top + 1.7 * k], 1.15, 0.24, out);
}

/**
 * A round wire `r` thick along a 3D path (board mm, heights scaled): a ribbon facing the viewer
 * goes into the depth buffer, so a turn in front hides the one behind, and both its edges are drawn.
 */
function wire(B: Build, path: number[], r: number, out: Solid, layer: LayerId = 'parts'): void {
  const v = viewOf(B);
  const n = path.length / 3;
  if (n < 2) return;
  const L: number[] = [], R: number[] = [];
  let e = [0, 0, 1];
  for (let i = 0; i < n; i++) {
    const p = i > 0 ? i - 1 : i, q = i < n - 1 ? i + 1 : i;
    const t = [0, 1, 2].map((c) => path[q * 3 + c] - path[p * 3 + c]);
    const x = [t[1] * v[2] - t[2] * v[1], t[2] * v[0] - t[0] * v[2], t[0] * v[1] - t[1] * v[0]];
    const m = Math.hypot(x[0], x[1], x[2]);
    if (m > 1e-9) e = x.map((c) => c / m);
    for (let c = 0; c < 3; c++) {
      L.push(path[i * 3 + c] + e[c] * r);
      R.push(path[i * 3 + c] - e[c] * r);
    }
  }
  for (let i = 0; i + 1 < n; i++) {
    const quad = [...L.slice(i * 3, i * 3 + 6), ...R.slice(i * 3 + 3, i * 3 + 6), ...R.slice(i * 3, i * 3 + 3)];
    out.faces.push([quad]);
    if (B.set.shadows) (out.shade ??= []).push([quad]);
  }
  if (shows(B.cam, LOD.trace, 2 * r)) lines(out, layer, LINEWORK, [L, R]);
  else lines(out, layer, LINEWORK, [path]);
}

/** Dark hatching on the sides of a prism that face the viewer, such as a valve's blackened anode. */
function darkSides(B: Build, ring: number[], z0: number, z1: number, out: Solid): void {
  if (!B.set.topHatch) return;
  const gap = B.cam.gap(TOP_MM * (1.6 - 0.7 * tone));
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
    if (!facing(B, ax, ay, bx, by)) continue;
    hatchFace(B, [ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z1], 64, gap, TOPS, out, 'tops');
  }
}

/** Seven-segment windows for one digit in its own (x right, y up) frame, cell `w` wide and `h` high, each as [lit?, ring]. */
function sevenSegments(digit: number, w: number, h: number): [boolean, number[]][] {
  // Segments a to g, lit by digit.
  const LIT = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  const t = Math.min(w, h) * 0.16, hw = w / 2, hh = h / 2, k = t / 2;
  const bar = (x0: number, y0: number, x1: number, y1: number) => {
    // A pointed bar from (x0, y0) to (x1, y1), `t` thick.
    const dx = x1 - x0, dy = y1 - y0, m = Math.hypot(dx, dy), ux = dx / m, uy = dy / m, nx = -uy * k, ny = ux * k;
    return [x0, y0, x0 + ux * k + nx, y0 + uy * k + ny, x1 - ux * k + nx, y1 - uy * k + ny, x1, y1, x1 - ux * k - nx, y1 - uy * k - ny, x0 + ux * k - nx, y0 + uy * k - ny];
  };
  const slant = (ring: number[]) => ring.map((v, i) => (i % 2 ? v : v + ring[i + 1] * 0.1));
  const g = 0.12 * t;
  const segs: Record<string, number[]> = {
    a: bar(-hw + g, hh, hw - g, hh), g: bar(-hw + g, 0, hw - g, 0), d: bar(-hw + g, -hh, hw - g, -hh),
    f: bar(-hw, hh - g, -hw, g), b: bar(hw, hh - g, hw, g), e: bar(-hw, -g, -hw, -hh + g), c: bar(hw, -g, hw, -hh + g),
  };
  const on = new Set(LIT[digit]);
  return Object.entries(segs).map(([name, ring]) => [on.has(name), slant(ring)]);
}

/** The solid for a part on the board. */
export function model(B: Build, p: Part): Solid {
  const out = newSolid('parts');
  const f = frameOf(p);
  const k = B.set.heightScale;
  const s = p.size;
  const foot = footprint(p.kind, s);
  tone = p.fill ?? 0.5;
  switch (p.kind) {
    case 'chip': {
      const [L, W, H, cls] = s;
      const z = H * k;
      if (cls === LED) {
        prism(B, box(f, 0, 0, L / 2, W / 2), 0, z * 0.55, { pen: LINEWORK }, out);
        const lens = box(f, 0, 0, L / 2 - 0.12, W / 2 - 0.12);
        prism(B, lens, z * 0.55, z * 1.2, { pen: LINEWORK }, out);
        out.lines.push({ pen: TOPS, layer: 'tops', pts: [...P3(f, -L / 2 + 0.3, -W / 2 + 0.12, z * 1.2), ...P3(f, -L / 2 + 0.3, W / 2 - 0.12, z * 1.2)] });
        break;
      }
      const body = box(f, 0, 0, L / 2, W / 2);
      prism(B, body, 0, z, { pen: LINEWORK }, out);
      const t = Math.max(0.18, L * 0.2);
      if (shows(B.cam, LOD.terminal, t)) {
        for (const sgn of [-1, 1]) {
          const a = sgn * (L / 2 - t);
          out.lines.push({ pen: LINEWORK, layer: 'parts', pts: [...P3(f, a, -W / 2, 0), ...P3(f, a, -W / 2, z), ...P3(f, a, W / 2, z), ...P3(f, a, W / 2, 0)] });
        }
        if (cls === RES) darkTop(B, box(f, 0, 0, L / 2 - t, W / 2), z, out);
      } else if (cls === RES) darkTop(B, body, z, out);
      break;
    }
    case 'gull': {
      const [L, W, H, pitch, , , sides] = s;
      moulded(B, f, sides === 4 ? L / 2 : L / 2, W / 2, 0.1, H, out, p);
      leads(B, f, foot.pads, [L / 2, W / 2], H * 0.3 * k, out, pitch);
      if (p.sink && B.set.heatsinks) heatSink(B, f, L / 2 - 0.5, W / 2 - 0.5, H * k, out, p.seed);
      break;
    }
    case 'sot':
      moulded(B, f, 1.45, 0.65, 0.05, 1.1, out, p);
      leads(B, f, foot.pads, [1.45, 0.65], 0.35 * k, out, 0.95);
      break;
    case 'sot223':
      moulded(B, f, 3.25, 1.75, 0.1, 1.7, out, p);
      leads(B, f, foot.pads, [3.25, 1.75], 0.55 * k, out, 2.3);
      break;
    case 'dpak': {
      prism(B, box(f, 0, 2.3, 3.3, 3.2), 0, 0.55 * k, { pen: LINEWORK }, out);
      const top = box(f, 0, -0.6, 3.1, 3.0);
      prism(B, top, 0.05, 2.3 * k, { pen: LINEWORK }, out);
      const sunk = p.sink && B.set.heatsinks;
      const window = sunk ? null : print(B, topPlate(B, f, 0, -0.6, 3.1, 3.0, 2.3 * k), markingOf(p, B.set.seed), out, p.seed);
      darkTop(B, top, 2.3 * k, out, window ? [window] : []);
      leads(B, f, foot.pads, [3.1, 3.6], 0.8 * k, out, 2.28);
      if (p.sink && B.set.heatsinks) heatSink(B, f, 3.1, 3.0, 2.3 * k, out, p.seed);
      break;
    }
    case 'qfn': {
      const [S, H] = s;
      moulded(B, f, S / 2, S / 2, 0, H, out, p);
      break;
    }
    case 'bga': {
      const [sub, mold, H, bare] = s;
      prism(B, box(f, 0, 0, sub / 2, sub / 2), 0.25 * k, 0.65 * k, { pen: LINEWORK }, out);
      if (bare) {
        // A flip-chip: the bare die on its underfill, ringed by the substrate's own small capacitors.
        const die = mold * 0.55, zd = 0.65 * k + 0.75 * k;
        prism(B, box(f, 0, 0, die / 2 + 0.25, die / 2 + 0.25), 0.65 * k, 0.8 * k, { pen: LINEWORK, shade: false }, out);
        const top = box(f, 0, 0, die / 2, die / 2);
        prism(B, top, 0.8 * k, zd, { pen: LINEWORK }, out);
        darkTop(B, top, zd, out, [], TOP_MM * 0.8);
        const caps = Math.max(2, Math.floor(sub / 4));
        const ring = (die / 2 + sub / 2) / 2 + 0.2;
        if (shows(B.cam, LOD.terminal, 0.5)) for (let side = 0; side < 4; side++)
          for (let i = 0; i < caps; i++) {
            const t = ((i + 0.5) / caps - 0.5) * die;
            const [a, b] = [[t, -ring], [ring, t], [-t, ring], [-ring, -t]][side];
            prism(B, side % 2 ? box(f, a, b, 0.25, 0.5) : box(f, a, b, 0.5, 0.25), 0.65 * k, 0.65 * k + 0.5 * k, { pen: LINEWORK, shade: false }, out);
          }
        break;
      }
      if (p.sink && B.set.heatsinks) {
        prism(B, box(f, 0, 0, mold / 2, mold / 2), 0.65 * k, H * k, { pen: LINEWORK }, out);
        heatSink(B, f, Math.min(sub / 2, mold / 2 + 1.5), Math.min(sub / 2, mold / 2 + 1.5), H * k, out, p.seed);
      } else moulded(B, f, mold / 2, mold / 2, 0.65, H, out, p);
      break;
    }
    case 'can': {
      const [D, H] = s;
      const r = D / 2;
      prism(B, chamfered(p.x, p.y, f.ux, f.uy, r + 0.15, r + 0.15, D * 0.13), 0, 1.0 * k, { pen: LINEWORK }, out);
      const z = H * k;
      cylinder(B, p.x, p.y, r, 1.0 * k, z, { pen: LINEWORK }, out);
      canTop(B, f, r, z, out, p.seed);
      break;
    }
    case 'radial': {
      const [D, H] = s;
      const r = D / 2, z = H * k;
      cylinder(B, p.x, p.y, r, 0, z, { pen: LINEWORK }, out);
      // The rolled crimp below the top, and the printed sleeve's stripe on the minus side.
      const crimp = circle(p.x, p.y, r + 0.01, segments(B, r));
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts: at(crimp, z - Math.min(1.4, z * 0.12)), closed: true });
      for (let i = -3; i <= 3; i++) {
        const t = i * 0.11;
        const bx = Math.cos(t) * r * 1.002, by = Math.sin(t) * r * 1.002;
        const x = p.x + f.ux * bx + f.vx * by, y = p.y + f.uy * bx + f.vy * by;
        out.lines.push({ pen: TOPS, layer: 'tops', pts: [x, y, z * 0.04, x, y, z - Math.min(1.6, z * 0.14)] });
      }
      canTop(B, f, r, z, out, p.seed);
      break;
    }
    case 'inductor': {
      const [S, H] = s;
      const z = H * k;
      const body = rounded(p.x, p.y, f.ux, f.uy, S / 2, S / 2, S * 0.12, 3);
      prism(B, body, 0, z, { pen: LINEWORK }, out);
      const drum = circle(p.x, p.y, S * 0.36, segments(B, S * 0.36));
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts: at(drum, z + 0.001), closed: true });
      darkTop(B, body, z, out, [drum], TOP_MM * 1.25);
      break;
    }
    case 'drum-inductor': {
      const z = foot.h * k;
      cylinder(B, p.x, p.y, 3.25, 0, 0.75 * k, { pen: LINEWORK }, out);
      cylinder(B, p.x, p.y, 2.65, 0.75 * k, 3.75 * k, { pen: LINEWORK }, out);
      cylinder(B, p.x, p.y, 3.25, 3.75 * k, z, { pen: LINEWORK }, out);
      darkTop(B, circle(p.x, p.y, 3.25, segments(B, 3.25)), z, out);
      // One continuous wire winds up the waist between the two ferrite flanges.
      if (shows(B.cam, LOD.terminal, 0.6 * k)) {
        const turn = segments(B, 2.65), pts: number[] = [];
        for (let i = 0; i <= 5 * turn; i++) {
          const t = 2 * Math.PI * i / turn;
          pts.push(...P3(f, 2.66 * Math.cos(t), 2.66 * Math.sin(t), (0.75 + 0.6 * i / turn) * k));
        }
        lines(out, 'parts', LINEWORK, [pts]);
      }
      if (B.set.leads) for (const pad of foot.pads)
        prism(B, box(f, pad.a, 0, 0.55, 1.2), 0, 0.4 * k, { pen: LINEWORK, layer: 'leads' }, out);
      break;
    }
    case 'crystal': {
      const [L, W, H, type] = s;
      if (type === 3) {
        // A watch crystal's silver tube lying on the board, its wires bent down to the pads.
        const r = W / 2, zc = r + 0.05 * k;
        lying(B, f, -L / 2, L / 2, r, zc, out);
        lying(B, f, -L / 2 - 0.4, -L / 2, r * 0.8, zc, out);
        if (B.set.leads) for (const pad of foot.pads)
          out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, -L / 2 - 0.4, pad.b * 0.4, zc), ...P3(f, pad.a + 0.3, pad.b, zc), ...P3(f, pad.a, pad.b, 0)] });
        break;
      }
      if (type === 2) {
        // An HC-49/U can standing on its wires above a rolled rim.
        const z0 = 0.4 * k, zr = 0.9 * k;
        leadedBody(B, f, foot.pads, rounded(p.x, p.y, f.ux, f.uy, L / 2 + 0.15, W / 2 + 0.15, W / 2 + 0.15, 6), z0, zr, out);
        const can = rounded(p.x, p.y, f.ux, f.uy, L / 2, W / 2, W / 2, 6);
        prism(B, can, zr, H * k, { pen: LINEWORK, shade: false }, out);
        for (const sgn of [-1, 1]) shadeRound(B, X(f, sgn * (L / 2 - W / 2), 0), Y(f, sgn * (L / 2 - W / 2), 0), W / 2, zr, H * k, out);
        print(B, topPlate(B, f, 0, 0, L / 2, W / 2, H * k), plain('16.000'), out, p.seed);
        break;
      }
      if (type === 1) {
        prism(B, box(f, 0, 0, L / 2, W / 2), 0, 0.45 * k, { pen: LINEWORK }, out);
        prism(B, box(f, 0, 0, L / 2 - 0.2, W / 2 - 0.2), 0.45 * k, H * k, { pen: LINEWORK }, out);
      } else {
        prism(B, box(f, 0, 0, L / 2 + 0.2, W / 2 + 0.2), 0, 0.5 * k, { pen: LINEWORK }, out);
        const can = rounded(p.x, p.y, f.ux, f.uy, L / 2, W / 2, W / 2, 6);
        prism(B, can, 0.5 * k, H * k, { pen: LINEWORK, shade: false }, out);
        for (const sgn of [-1, 1]) shadeRound(B, X(f, sgn * (L / 2 - W / 2), 0), Y(f, sgn * (L / 2 - W / 2), 0), W / 2, 0.5 * k, H * k, out);
        out.lines.push({ pen: LINEWORK, layer: 'parts', pts: at(rounded(p.x, p.y, f.ux, f.uy, L / 2 - 0.5, W / 2 - 0.5, W / 2 - 0.5, 6), H * k + 0.001), closed: true });
      }
      break;
    }
    case 'diode': {
      const [L, W, H] = s;
      const top = chamfered(p.x, p.y, f.ux, f.uy, L / 2, W / 2, 0.25);
      prism(B, top, 0.05, H * k, { pen: LINEWORK }, out);
      const stripe = box(f, L / 2 - 0.9, 0, 0.35, W / 2 - 0.05);
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts: at(stripe, H * k + 0.001), closed: true });
      darkTop(B, top, H * k, out, [stripe]);
      for (const sgn of [-1, 1]) prism(B, box(f, sgn * (L / 2 + 0.25), 0, 0.25, W * 0.3), 0, 0.45 * H * k, { pen: LINEWORK, shade: false }, out);
      break;
    }
    case 'switch': {
      const [S, H, d, cap] = s;
      if (cap) {
        // A big tactile switch under a square keycap with a dished top.
        const zb = 3.6 * k, zc = 4.6 * k;
        prism(B, box(f, 0, 0, S / 2, S / 2), 0, zb, { pen: LINEWORK }, out);
        darkTop(B, box(f, 0, 0, S / 2, S / 2), zb, out, [], TOP_MM * 1.4);
        cylinder(B, p.x, p.y, 1.8, zb, zc, { pen: LINEWORK }, out);
        const key = chamfered(p.x, p.y, f.ux, f.uy, S / 2 - 1.3, S / 2 - 1.3, 0.8);
        prism(B, key, zc, H * k, { pen: LINEWORK }, out);
        if (shows(B.cam, LOD.terminal, 0.8)) lines(out, 'parts', LINEWORK, [at(rounded(p.x, p.y, f.ux, f.uy, S / 2 - 2.4, S / 2 - 2.4, 1.2), H * k + 0.001)], true);
        for (const pad of foot.pads) prism(B, box(f, Math.sign(pad.a) * (S / 2 + 0.25), pad.b, 0.25, 0.35), 0, 0.5 * k, { pen: LINEWORK, shade: false }, out);
        break;
      }
      prism(B, box(f, 0, 0, S / 2, S / 2), 0, H * 0.55 * k, { pen: LINEWORK }, out);
      darkTop(B, box(f, 0, 0, S / 2, S / 2), H * 0.55 * k, out, [circle(p.x, p.y, d / 2 + 0.3, segments(B, d / 2))], TOP_MM * 1.4);
      cylinder(B, p.x, p.y, d / 2, H * 0.55 * k, H * k, { pen: LINEWORK }, out);
      for (const pad of foot.pads) {
        const sgn = Math.sign(pad.a);
        prism(B, box(f, sgn * (S / 2 + 0.25), pad.b, 0.25, 0.35), 0, 0.5 * k, { pen: LINEWORK, shade: false }, out);
      }
      break;
    }
    case 'slide-switch': {
      const z = 1.8 * k;
      prism(B, box(f, 0, 0, 3.3, 1.35), 0, z, { pen: LINEWORK }, out);
      leads(B, f, foot.pads, [3.3, 1.35], 0.4 * k, out, 2);
      if (shows(B.cam, LOD.terminal, 1.2))
        lines(out, 'parts', LINEWORK, [at(box(f, 0, 0, 2.15, 0.65), z)], true);
      const slider = box(f, p.seed % 2 ? 1.25 : -1.25, 0, 0.75, 0.58);
      prism(B, slider, z, foot.h * k, { pen: LINEWORK }, out);
      darkTop(B, slider, foot.h * k, out);
      break;
    }
    case 'mic': {
      prism(B, box(f, 0, 0, 2, 1.5), 0, 0.3 * k, { pen: LINEWORK }, out);
      const lid = rounded(p.x, p.y, f.ux, f.uy, 1.85, 1.35, 0.4);
      prism(B, lid, 0.3 * k, foot.h * k, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.terminal, 0.65)) {
        const port = circle(X(f, -0.9, 0), Y(f, -0.9, 0), 0.325, segments(B, 0.325));
        lines(out, 'parts', LINEWORK, [at(port, foot.h * k)], true);
      }
      break;
    }
    case 'to92': {
      if (s[0] === 1) {
        // A TO-18 metal can: a flange with its tab, the can, and a bevel round its top.
        const z0 = 1.5 * k, zf = z0 + 0.5 * k, zt = foot.h * k;
        const flange = circle(p.x, p.y, 2.7, segments(B, 2.7));
        leadedBody(B, f, foot.pads, flange, z0, zf, out);
        const tab = rect(X(f, -1.9, -1.9), Y(f, -1.9, -1.9), (f.ux + f.vx) / Math.SQRT2, (f.uy + f.vy) / Math.SQRT2, 1.05, 0.4);
        prism(B, tab, z0, zf, { pen: LINEWORK }, out);
        cylinder(B, p.x, p.y, 2.35, zf, zt, { pen: LINEWORK }, out);
        if (shows(B.cam, LOD.terminal, 0.6)) lines(out, 'parts', LINEWORK, [at(circle(p.x, p.y, 1.9, segments(B, 1.9)), zt + 0.001)], true);
        break;
      }
      const body = to92Ring(p, 2.4, segments(B, 2.4));
      leadedBody(B, f, foot.pads, body, 1.5 * k, foot.h * k, out);
      darkTop(B, body, foot.h * k, out);
      // The flat face is the chord across −b, from −30° round to 210°.
      print(B, sidePlate(f, -2.4 * Math.cos(Math.PI / 6), 2.4 * Math.cos(Math.PI / 6), -1.2, 1.5 * k, foot.h * k), markingOf(p, B.set.seed), out, p.seed);
      break;
    }
    case 'film': {
      const body = rounded(p.x, p.y, f.ux, f.uy, 3.6, 1.4, 0.45);
      leadedBody(B, f, foot.pads, body, 0.6 * k, foot.h * k, out);
      print(B, topPlate(B, f, 0, 0, 3.6, 1.4, foot.h * k), plain('100N'), out, p.seed);
      break;
    }
    case 'tantalum': {
      const z = foot.h * k, body = chamfered(p.x, p.y, f.ux, f.uy, 2.85, 1.6, 0.35);
      prism(B, body, 0.12 * k, z, { pen: LINEWORK, cast: false }, out);
      out.casts.push({ ring: body, h: z });
      const stripe = box(f, -1.95, 0, 0.35, 1.55);
      if (shows(B.cam, LOD.terminal, 0.7)) {
        lines(out, 'parts', LINEWORK, [at(stripe, z)], true);
        darkTop(B, body, z, out, [stripe]);
      } else darkTop(B, body, z, out);
      if (B.set.leads) for (const pad of foot.pads)
        prism(B, box(f, pad.a, 0, 0.48, 1.05), 0, 0.6 * k, { pen: LINEWORK, layer: 'leads' }, out);
      break;
    }
    case 'coax': {
      const layer = 'connectors', z = foot.h * k, floor = 1.2 * k;
      prism(B, box(f, 0, 0, 1.75, 1.75), 0, 0.65 * k, { pen: LINEWORK, layer }, out);
      cylinder(B, p.x, p.y, 1.6, 0.65 * k, z, { pen: LINEWORK, layer, top: false }, out);
      const rim = circle(p.x, p.y, 1.6, segments(B, 1.6));
      const socket = circle(p.x, p.y, 1.13, segments(B, 1.13));
      recessedLid(rim, [socket], z, floor, layer, out);
      if (shows(B.cam, LOD.pinOne, 0.6))
        cylinder(B, p.x, p.y, 0.3, floor, 1.95 * k, { pen: LINEWORK, layer }, out);
      if (B.set.leads) for (const pad of foot.pads)
        prism(B, box(f, pad.a, pad.b, pad.ha * 0.8, pad.hb * 0.8), 0, 0.25 * k, { pen: LINEWORK, layer: 'leads' }, out);
      break;
    }
    case 'opto-slot': {
      const z = foot.h * k;
      prism(B, box(f, 0, 0, 2.35, 1.5), 0.65 * k, 1.75 * k, { pen: LINEWORK }, out);
      for (const side of [-1, 1]) {
        const tower = box(f, 0, side * 3, 2.55, 1.5);
        leadedBody(B, f, foot.pads.filter((pad) => pad.b * side > 0), tower, 0.65 * k, z, out);
        darkTop(B, tower, z, out);
        if (shows(B.cam, LOD.terminal, 0.8)) {
          const b = side * 1.5;
          lines(out, 'parts', LINEWORK, [[...P3(f, -0.4, b, 3.4 * k), ...P3(f, 0.4, b, 3.4 * k), ...P3(f, 0.4, b, 5.1 * k), ...P3(f, -0.4, b, 5.1 * k)]], true);
        }
      }
      break;
    }
    case 'sounder': {
      const z = foot.h * k, floor = 5.65 * k;
      cylinder(B, p.x, p.y, 5.5, 0, 1.0 * k, { pen: LINEWORK }, out);
      cylinder(B, p.x, p.y, 5.2, 1.0 * k, z, { pen: LINEWORK, top: false, cast: false }, out);
      const rim = circle(p.x, p.y, 5.2, segments(B, 5.2));
      out.casts.push({ ring: rim, h: z });
      const port = circle(p.x, p.y, 1.65, segments(B, 1.65));
      recessedLid(rim, [port], z, floor, 'parts', out);
      darkTop(B, port, floor, out);
      if (shows(B.cam, LOD.marking, 1.6))
        lines(out, 'parts', LINEWORK, [[...P3(f, -4.3, 0, z), ...P3(f, -2.7, 0, z)], [...P3(f, -3.5, -0.8, z), ...P3(f, -3.5, 0.8, z)]]);
      break;
    }
    case 'radio-module': {
      const boardZ = 0.8 * k, lidZ = foot.h * k;
      prism(B, box(f, 0, 0, 6, 3.9), 0, boardZ, { pen: LINEWORK }, out);
      const shield = chamfered(X(f, -1.95, 0), Y(f, -1.95, 0), f.ux, f.uy, 3.65, 3.2, 0.45);
      prism(B, shield, boardZ, lidZ, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.terminal, 0.8)) {
        const track = [[1.7, -2.9], [5.35, -2.9], [5.35, -1.45], [2.65, -1.45], [2.65, 0], [5.35, 0], [5.35, 1.45], [2.65, 1.45], [2.65, 2.9], [5.35, 2.9]];
        lines(out, 'parts', COPPER, [track.flatMap(([a, b]) => P3(f, a, b, boardZ))]);
      }
      if (B.set.leads && shows(B.cam, LOD.lead, 1.5)) for (const pad of foot.pads)
        lines(out, 'leads', LINEWORK, [at(box(f, pad.a, pad.b * 0.94, pad.ha, 0.23), boardZ)], true);
      break;
    }
    case 'reflective-sensor': {
      const z = foot.h * k, body = chamfered(p.x, p.y, f.ux, f.uy, 2.9, 1.55, 0.3);
      prism(B, body, 0, z, { pen: LINEWORK, top: false }, out);
      const emitter = circle(X(f, -1.4, 0), Y(f, -1.4, 0), 0.85, segments(B, 0.85));
      const receiver = box(f, 1.35, 0, 0.85, 0.95);
      const windows = [emitter, receiver];
      recessedLid(body, windows, z, 1.6 * k, 'parts', out);
      for (const ring of windows) darkTop(B, ring, 1.6 * k, out);
      break;
    }
    case 'encoder': {
      const can = chamfered(p.x, p.y, f.ux, f.uy, 4.9, 4.15, 0.65);
      leadedBody(B, f, foot.pads, can, 0.75 * k, 4.4 * k, out);
      cylinder(B, p.x, p.y, 3.15, 4.4 * k, 6.2 * k, { pen: LINEWORK }, out);
      // A chord across the circular shaft keys the knob to the spindle.
      const shaft: number[] = [], n = segments(B, 2);
      for (let i = 0; i <= n; i++) {
        const t = Math.PI * (0.25 + 1.5 * i / n);
        shaft.push(X(f, 2 * Math.cos(t), 2 * Math.sin(t)), Y(f, 2 * Math.cos(t), 2 * Math.sin(t)));
      }
      if (s[0] === 1) {
        prism(B, shaft, 6.2 * k, 7.2 * k, { pen: LINEWORK }, out);
        knob(B, p.x, p.y, 7.2 * k, foot.h * k, out, f);
        break;
      }
      prism(B, shaft, 6.2 * k, foot.h * k, { pen: LINEWORK, cast: false }, out);
      out.casts.push({ ring: shaft, h: foot.h * k });
      break;
    }
    case 'loop-tp': {
      cylinder(B, p.x, p.y, 1.35, 0, 2.25 * k, { pen: LINEWORK }, out);
      // The stamped eye stands in the a-z plane. Keep its centre open to both the board and the light.
      const n = segments(B, 1.7);
      const ring = (b: number, r: number) => {
        const pts: number[] = [];
        for (let i = 0; i < n; i++) {
          const t = 2 * Math.PI * i / n;
          pts.push(...P3(f, r * Math.cos(t), b, (3.5 + r * Math.sin(t)) * k));
        }
        return pts;
      };
      const front = [ring(-0.22, 1.7), ring(-0.22, 1.05)], back = [ring(0.22, 1.7), ring(0.22, 1.05)];
      out.faces.push(front, back);
      lines(out, 'parts', LINEWORK, [...front, ...back], true);
      for (let rim = 0; rim < 2; rim++) {
        const a = front[rim], b = back[rim];
        for (let i = 0; i < a.length; i += 3) {
          const j = (i + 3) % a.length;
          out.faces.push([[...a.slice(i, i + 3), ...a.slice(j, j + 3), ...b.slice(j, j + 3), ...b.slice(i, i + 3)]]);
        }
      }
      if (B.set.shadows) (out.shade ??= []).push(front, back);
      break;
    }
    case 'photoresistor': {
      const z = foot.h * k;
      const disc = circle(p.x, p.y, 2.5, segments(B, 2.5));
      leadedBody(B, f, foot.pads, disc, 1.9 * k, z, out);
      if (shows(B.cam, LOD.terminal, 0.65)) {
        const track: number[] = [];
        for (let i = 0; i < 6; i++) {
          const b = (i - 2.5) * 0.65;
          const a = Math.sqrt(2.05 ** 2 - b * b) * (i % 2 ? -1 : 1);
          track.push(...P3(f, -a, b, z), ...P3(f, a, b, z));
        }
        lines(out, 'parts', LINEWORK, [track]);
      }
      break;
    }
    case 'seven-segment': {
      const z = foot.h * k, body = box(f, 0, 0, 5.1, 7.1);
      leadedBody(B, f, foot.pads, body, 0.65 * k, z, out);
      const windows: number[][] = [];
      if (shows(B.cam, LOD.terminal, 0.95)) {
        // Each pointed window follows the same slight slant as the digit.
        const segment = (a: number, b: number, half: number, vertical: boolean) => {
          const ring: number[] = [];
          for (const [u, v] of [[-half, 0], [-half + 0.45, -0.45], [half - 0.45, -0.45], [half, 0], [half - 0.45, 0.45], [-half + 0.45, 0.45]]) {
            const y = b + (vertical ? u : v), x = a + (vertical ? -v : u) + 0.08 * y;
            ring.push(X(f, x, y), Y(f, x, y));
          }
          windows.push(ring);
        };
        for (const b of [-4.5, 0, 4.5]) segment(-0.35, b, 2.0, false);
        for (const a of [-2.55, 1.85]) for (const b of [-2.25, 2.25]) segment(a, b, 2.05, true);
        windows.push(circle(X(f, 3.3, -4.5), Y(f, 3.3, -4.5), 0.5, segments(B, 0.5)));
        lines(out, 'parts', LINEWORK, windows.map((ring) => at(ring, z)), true);
      }
      darkTop(B, body, z, out, windows);
      break;
    }
    case 'trimmer': {
      if (s[0] === 1) {
        // A multi-turn trimmer: a tall dark box, its brass screw at −a and its value printed on top.
        const z = foot.h * k;
        const body = box(f, 0, 0, 4.77, 2.42);
        prism(B, body, 0, z, { pen: LINEWORK }, out);
        const cx = X(f, -3.1, 0), cy = Y(f, -3.1, 0);
        const screw = circle(cx, cy, 1.15, segments(B, 1.15));
        cylinder(B, cx, cy, 1.15, z, z + 0.7 * k, { pen: LINEWORK }, out);
        if (shows(B.cam, LOD.terminal, 0.7)) lines(out, 'parts', LINEWORK, [[...P3(f, -3.1, -0.9, z + 0.7 * k + 0.001), ...P3(f, -3.1, 0.9, z + 0.7 * k + 0.001)]]);
        const window = print(B, topPlate(B, f, 1.2, 0, 3.2, 2.2, z), plain('103'), out, p.seed);
        darkTop(B, body, z, out, window ? [screw, window] : [screw]);
        legs(B, f, foot.pads, 0.3 * k, out);
        break;
      }
      prism(B, box(f, 0, 0, 3.5, 2.6), 0, 2.5 * k, { pen: LINEWORK }, out);
      cylinder(B, p.x, p.y, 2.4, 2.5 * k, foot.h * k, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.terminal, 3.4)) out.lines.push({ pen: TOPS, layer: 'tops', pts: [...P3(f, -1.7, 0, foot.h * k), ...P3(f, 1.7, 0, foot.h * k)] });
      break;
    }
    case 'sip':
      prism(B, box(f, 0, 0, foot.hl - 0.3, 0.85), 0.8 * k, foot.h * k, { pen: LINEWORK }, out);
      if (B.set.leads && shows(B.cam, LOD.pin, 2.54))
        for (const pad of foot.pads) out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, pad.a, 0, 0), ...P3(f, pad.a, 0, 0.8 * k)] });
      break;
    case 'dip-switch': {
      const body = box(f, 0, 0, foot.hl - 0.2, 3.1), z = 2.8 * k;
      const detailed = shows(B.cam, LOD.pin, 2.54);
      prism(B, body, 0, z, { pen: LINEWORK, top: !detailed }, out);
      if (detailed) {
        const row = foot.pads.slice(0, s[0]);
        recessedLid(body, row.map(({ a }) => box(f, a, 0, 0.78, 1.85)), z, z - 0.55 * k, 'parts', out);
        row.forEach(({ a }, i) => prism(B, box(f, a, i % 2 ? 0.9 : -0.9, 0.65, 0.8), z - 0.55 * k, foot.h * k, { pen: LINEWORK }, out));
      }
      leads(B, f, foot.pads, [foot.hl - 0.2, 3.1], 1.1 * k, out, 2.54, true);
      break;
    }
    case 'toroid': {
      const n = segments(B, 4.5),
        z = foot.h * k;
      const outer = circle(p.x, p.y, 4.5, n),
        inner = circle(p.x, p.y, 2.1, n);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        out.casts.push({
          ring: [outer[2 * i], outer[2 * i + 1], outer[2 * j], outer[2 * j + 1], inner[2 * j], inner[2 * j + 1], inner[2 * i], inner[2 * i + 1]],
          h: z,
        });
      }
      prism(B, outer, 0, z, { pen: LINEWORK, top: false, cast: false, shade: false }, out);
      recessedLid(outer, [inner], z, 0, 'parts', out);
      // Each turn crosses the top, wraps down the outside and comes up through the bore.
      if (shows(B.cam, LOD.lead, 1.1)) for (let i = 0; i < 12; i++) {
        const t = i * Math.PI / 6;
        const atRadius = (r: number, angle: number, height: number) => P3(f, r * Math.cos(angle), r * Math.sin(angle), height);
        lines(out, 'parts', COPPER, [[...atRadius(2.08, t, 0), ...atRadius(2.08, t, z),
          ...atRadius(4.52, t + 0.2, z), ...atRadius(4.52, t + 0.3, 0)]]);
      }
      break;
    }

    case 'header': {
      const [cols, rows, female] = s;
      const hl = (cols * 2.54) / 2, hw = (rows * 2.54) / 2;
      const base = box(f, 0, 0, hl, hw);
      if (female) {
        // A socket strip: one tall dark block with a square entry over each contact.
        const zt = 8.5 * k;
        prism(B, box(f, 0, 0, hl - 0.05, hw - 0.05), 0, zt, { pen: LINEWORK }, out);
        const entries = shows(B.cam, LOD.pin, 2.54) ? foot.pads.map((pad) => box(f, pad.a, pad.b, 0.5, 0.5)) : [];
        lines(out, 'parts', LINEWORK, entries.map((e) => at(e, zt + 0.001)), true);
        if (shows(B.cam, LOD.pin, 2.54)) for (let i = 1; i < cols; i++) {
          const a = -hl + i * 2.54;
          lines(out, 'parts', LINEWORK, [[...P3(f, a, -hw + 0.05, zt * 0.15), ...P3(f, a, -hw + 0.05, zt)]]);
        }
        darkTop(B, box(f, 0, 0, hl - 0.05, hw - 0.05), zt, out, entries);
        break;
      }
      const zb = 2.5 * k, zt = 8.5 * k;
      prism(B, base, 0, zb, { pen: LINEWORK }, out);
      const posts = foot.pads.map((pad) => box(f, pad.a, pad.b, 0.32, 0.32));
      darkTop(B, base, zb, out, posts);
      const single = shows(B.cam, LOD.pin, 2.54);
      for (const pad of foot.pads) {
        if (!B.set.leads) break;
        if (single) prism(B, box(f, pad.a, pad.b, 0.32, 0.32), zb, zt, { pen: LINEWORK, shade: false, layer: 'leads', cast: false }, out);
        else out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, pad.a, pad.b, zb), ...P3(f, pad.a, pad.b, zt)] });
      }
      if (B.set.leads) out.casts.push({ ring: box(f, 0, 0, hl - 1, hw - 1), h: zt });
      break;
    }
    case 'ffc': {
      const shell = { pen: LINEWORK, layer: 'connectors' } as const;
      prism(B, box(f, 0.15, 0, 2.65, 5.45), 0, 1.7 * k, shell, out);
      const latch = box(f, 1.15, 0, 1.25, 5.65);
      prism(B, latch, 1.7 * k, foot.h * k, shell, out);
      darkTop(B, latch, foot.h * k, out);
      mouth(out, f, 2.8, [opening(-4.45, 4.45, 0.45 * k, 1.2 * k)]);
      leads(B, f, foot.pads, [2.5, 5.45], 0.55 * k, out, 1);
      break;
    }
    case 'usbc': {
      const z = 3.2 * k;
      prism(B, box(f, 0.2, 0, 3.7, 4.47), 0, z * 0.5, { pen: LINEWORK, layer: 'connectors' }, out);
      prism(B, box(f, 0.2, 0, 3.7, 4.0), z * 0.5, z, { pen: LINEWORK, layer: 'connectors' }, out);
      mouth(out, f, 3.9, [stadium(3.9, z * 0.15, z * 0.85), [-3, z * 0.5, 3, z * 0.5]]);
      break;
    }
    case 'usba': {
      const z = 7 * k;
      const shell = box(f, 0.5, 0, 6.6, 7.0);
      prism(B, shell, 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
      mouth(out, f, 7.1, [opening(-6.2, 6.2, z * 0.12, z * 0.88), opening(-5.6, 5.6, z * 0.45, z * 0.6)]);
      for (const b of [-3, 3]) out.lines.push({ pen: LINEWORK, layer: 'connectors', pts: [...P3(f, 2, b - 1, z + 0.001), ...P3(f, 5, b - 1, z + 0.001), ...P3(f, 5, b + 1, z + 0.001), ...P3(f, 2, b + 1, z + 0.001)] });
      break;
    }
    case 'rj45': {
      const z = 13.5 * k;
      const shell = box(f, 0.3, 0, 10.6, 8.0);
      prism(B, shell, 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
      darkTop(B, shell, z, out, [], TOP_MM * 1.3);
      const m = (v: number) => v * k;
      mouth(out, f, 10.95, [[-5.8, m(2), -5.8, m(9.4), 5.8, m(9.4), 5.8, m(2), 1.8, m(2), 1.8, m(0.9), -1.8, m(0.9), -1.8, m(2)], opening(-7, -5.1, m(10.6), m(12.4)), opening(5.1, 7, m(10.6), m(12.4))]);
      break;
    }
    case 'jack': {
      const z = 11 * k;
      const shell = box(f, 0, 0, 7.2, 4.5);
      prism(B, shell, 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
      darkTop(B, shell, z, out);
      mouth(out, f, 7.2, [round2(0, z * 0.58, 3.1), round2(0, z * 0.58, 1.0, 12)]);
      break;
    }
    case 'jst': {
      const n = s[0];
      if (s[1] === 1) {
        // Side entry: a low housing opening towards +a, its contacts showing in the mouth.
        const hw = (n * 2 + 1.9) / 2, z = foot.h * k;
        const shell = box(f, 0.1, 0, 3.4, hw);
        prism(B, shell, 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
        darkTop(B, box(f, -1.6, 0, 1.7, hw), z, out, [], TOP_MM * 1.3);
        if (shows(B.cam, LOD.terminal, 0.8)) lines(out, 'connectors', LINEWORK, [[...P3(f, 0.1, -hw, z + 0.001), ...P3(f, 0.1, hw, z + 0.001)]]);
        mouth(out, f, 3.5, [opening(-hw + 0.7, hw - 0.7, 0.8 * k, 3.6 * k), opening(-hw + 1.4, hw - 1.4, 3.6 * k, 4.0 * k)]);
        if (shows(B.cam, LOD.pin, 2)) mouth(out, f, 3.5, foot.pads.map((pad) => [pad.b, 1.6 * k, pad.b, 2.8 * k]), false);
        break;
      }
      const hw = (n * 2 + 1.9) / 2, z = 6 * k;
      const shell = box(f, 0, 0, 2.25, hw);
      prism(B, shell, 0, z, { pen: LINEWORK, layer: 'connectors', top: false }, out);
      const cavity = box(f, 0.4, 0, 1.6, hw - 0.6);
      recessedLid(shell, [cavity], z, 1.5 * k, 'connectors', out);
      if (B.set.leads && shows(B.cam, LOD.pin, 2)) for (const pad of foot.pads)
        prism(B, box(f, 0.4, pad.b, 0.23, 0.23), 1.5 * k, z - 0.8 * k, { pen: LINEWORK, layer: 'leads' }, out);
      break;
    }
    case 'terminal': {
      const n = s[0];
      const hw = (n * 5.08) / 2, z = 10 * k;
      prism(B, box(f, 1.8, 0, 2.0, hw), 0, z * 0.62, { pen: LINEWORK, layer: 'connectors' }, out);
      prism(B, box(f, -1.8, 0, 2.0, hw), 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
      const holes: number[][] = [];
      for (const { b } of foot.pads) {
        const cx = X(f, -1.8, b), cy = Y(f, -1.8, b);
        const screw = circle(cx, cy, 1.5, segments(B, 1.5));
        out.lines.push({ pen: LINEWORK, layer: 'connectors', pts: at(screw, z + 0.001), closed: true });
        out.lines.push({ pen: LINEWORK, layer: 'connectors', pts: [...P3(f, -2.9, b + 0.4, z + 0.002), ...P3(f, -0.7, b - 0.4, z + 0.002)] });
        holes.push(screw);
        mouth(out, f, 3.8, [opening(b - 1.5, b + 1.5, z * 0.15, z * 0.45)]);
      }
      darkTop(B, box(f, -1.8, 0, 2.0, hw), z, out, holes, TOP_MM * 1.6);
      break;
    }
    case 'sdslot': {
      const z = 1.9 * k;
      const shell = box(f, 0, 0, 7.7, 7.4);
      prism(B, shell, 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
      for (const b of [-4, 0, 4]) out.lines.push({ pen: LINEWORK, layer: 'connectors', pts: [...P3(f, -3, b - 0.8, z + 0.001), ...P3(f, 1, b - 0.8, z + 0.001), ...P3(f, 2, b, z + 0.001), ...P3(f, 1, b + 0.8, z + 0.001), ...P3(f, -3, b + 0.8, z + 0.001)], closed: true });
      mouth(out, f, 7.7, [opening(-6.5, 6.5, z * 0.25, z * 0.7)]);
      break;
    }
    case 'to220': {
      if (s[0] === 1) {
        // Laid flat: the metal tab on the board under its screw, the moulding on the tab, the legs bent down at −a.
        const zt = 1.3 * k, zb = foot.h * k;
        const tab = box(f, 2.0, 0, 7.2, 5);
        prism(B, tab, 0, zt, { pen: LINEWORK }, out);
        const body = box(f, -2.3, 0, 4.4, 5);
        prism(B, body, zt * 0.5, zb, { pen: LINEWORK }, out);
        const window = print(B, topPlate(B, f, -2.3, 0, 4.2, 4.8, zb), markingOf(p, B.set.seed), out, p.seed);
        darkTop(B, body, zb, out, window ? [window] : []);
        cylinder(B, X(f, 5.6, 0), Y(f, 5.6, 0), 2.6, zt, zt + 1.6 * k, { pen: LINEWORK }, out);
        if (shows(B.cam, LOD.terminal, 0.8)) {
          const zs = zt + 1.6 * k + 0.001;
          lines(out, 'parts', LINEWORK, [[...P3(f, 5.6, -1.6, zs), ...P3(f, 5.6, 1.6, zs)], [...P3(f, 4, 0, zs), ...P3(f, 7.2, 0, zs)]]);
        }
        if (B.set.leads) for (const pad of foot.pads) {
          prism(B, box(f, -7.85, pad.b, 1.15, 0.4), 1.9 * k, 2.4 * k, { pen: LINEWORK, layer: 'leads' }, out);
          out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, pad.a + 0.3, pad.b, 2.15 * k), ...P3(f, pad.a, pad.b, 1.6 * k), ...P3(f, pad.a, pad.b, 0)] });
        }
        break;
      }
      // Standing up on its legs, its metal tab behind, with a finned sink behind that if it runs hot.
      const z0 = 3 * k, zb = 12 * k, zt = 18.5 * k;
      const body = box(f, 0, -0.6, 5, 2.25);
      prism(B, body, z0, zb, { pen: LINEWORK, cast: false }, out);
      darkTop(B, body, zb, out);
      print(B, sidePlate(f, -5, 5, -2.85, z0, zb), markingOf(p, B.set.seed), out, p.seed);
      const tab = box(f, 0, 1.0, 5, 0.65);
      prism(B, tab, z0, zt, { pen: LINEWORK, cast: false }, out);
      const hole = [] as number[];
      for (let i = 0; i < 16; i++) hole.push(...P3(f, Math.cos((i / 16) * Math.PI * 2) * 1.8, 0.34, zb + (zt - zb) * 0.55 + Math.sin((i / 16) * Math.PI * 2) * 1.8));
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts: hole, closed: true });
      out.casts.push({ ring: box(f, 0, 0, 5, 2.9), h: zt });
      legs(B, f, foot.pads, z0, out);
      if (p.sink && B.set.heatsinks) {
        const sink = newSolid('heatsinks');
        prism(B, box(f, 0, 2.6, 7, 0.9), 0, zt + 4 * k, { pen: LINEWORK, layer: 'heatsinks' }, sink);
        for (const a of [-6.4, -3.2, 0, 3.2, 6.4]) prism(B, box(f, a, 5.6, 0.4, 2.2), 0, zt + 4 * k, { pen: LINEWORK, layer: 'heatsinks' }, sink);
        out.faces.push(...sink.faces);
        out.lines.push(...sink.lines);
      }
      break;
    }
    case 'dip': {
      const n = s[0] / 2;
      const hl = (n * 2.54) / 2 + 0.4;
      // In a socket the chip sits higher, its legs ending in the socket's contacts.
      const seat = s[1] === 1 ? DIP_SEAT : 0;
      if (seat) dipSocket(B, f, hl + 0.8, foot.pads, out);
      const z0 = 0.5 + seat, H = 4 + seat;
      moulded(B, f, hl, 3.2, z0, H, out, p, false);
      dipTop(B, f, hl, 3.2, H, p, out);
      leads(B, f, foot.pads, [hl, 3.2], (1.7 + seat) * k, out, 2.54, true, seat * k);
      break;
    }
    case 'zif': {
      const [N, filled] = s;
      const hl = zifHalf(N), hw = 9, zb = 7 * k, zt = 8.2 * k;
      const span = ((N / 2 - 1) * 2.54) / 2;
      prism(B, box(f, 0, 0, hl, hw), 0, zb, { pen: LINEWORK }, out);
      // The sliding plate over the contacts, with a hole for each pin when it stands empty.
      const plate = box(f, ZIF_SHIFT, 0, span + 1.6, hw - 0.9);
      prism(B, plate, zb, zt, { pen: LINEWORK }, out);
      const holes: number[][] = [];
      if (!filled && shows(B.cam, LOD.pin, 2.54))
        for (const pad of foot.pads) holes.push(box(f, pad.a, pad.b, 0.45, 0.45));
      lines(out, 'parts', LINEWORK, holes.map((h) => at(h, zt + 0.001)), true);
      darkTop(B, plate, zt, out, holes);
      // The lever pivots at the −a end of the +b side: down along the side when locked, upright when open.
      const pivot = -hl + 2.5, lb = hw + 0.6, lz = 4 * k;
      rod(B, P3(f, pivot, hw - 0.1, lz), P3(f, pivot, lb + 0.5, lz), 1.4, 1.4, out);
      if (filled) {
        rod(B, P3(f, pivot, lb, lz), P3(f, hl - 3.6, lb, lz), 0.55, 0.55, out);
        rod(B, P3(f, hl - 3.8, lb, lz), P3(f, hl - 0.8, lb, lz), 0.75, 0.75, out);
        // A 600 mil DIP seated on the plate, its legs in the holes.
        const g: Frame = { ...f, x: X(f, ZIF_SHIFT, 0), y: Y(f, ZIF_SHIFT, 0) };
        const hc = ((N / 2) * 2.54) / 2 + 0.4, zc = zt / k;
        moulded(B, g, hc, 6.6, zc + 0.5, zc + 4.2, out, p, false);
        dipTop(B, g, hc, 6.6, zc + 4.2, p, out);
        leads(B, g, foot.pads.map((q) => ({ ...q, a: q.a - ZIF_SHIFT })), [hc, 6.6], (zc + 1.7) * k, out, 2.54, true, zt);
      } else {
        rod(B, P3(f, pivot, lb, lz), P3(f, pivot, lb, lz + 12 * k), 0.55, 0.55, out);
        rod(B, P3(f, pivot, lb, lz + 11.5 * k), P3(f, pivot, lb, lz + 14.5 * k), 0.75, 0.75, out);
      }
      break;
    }
    case 'led-th': {
      // On its legs a millimetre up: the flange with its flat by the cathode, then the body and its dome.
      const D = s[0], F = D + 0.8, r = D / 2;
      const z0 = 1 * k, zf = 2 * k, zd = foot.h * k - r * k;
      const flange: number[] = [];
      const nf = segments(B, F / 2);
      for (let i = 0; i < nf; i++) {
        const t = (i / nf) * Math.PI * 2;
        const a = Math.min(Math.cos(t) * F / 2, F / 2 - 0.45), b = Math.sin(t) * F / 2;
        flange.push(X(f, a, b), Y(f, a, b));
      }
      leadedBody(B, f, foot.pads, flange, z0, zf, out);
      cylinder(B, p.x, p.y, r, zf, zd, { pen: LINEWORK, top: false }, out);
      dome(B, p.x, p.y, r, zd, r * k, out);
      // The lead frame shows through the clear epoxy: the anvil under the dome.
      if (shows(B.cam, LOD.terminal, r))
        lines(out, 'tops', TOPS, [[...P3(f, r * 0.15, -r * 0.35, zd + r * k * 0.93), ...P3(f, r * 0.15, r * 0.35, zd + r * k * 0.93)]]);
      break;
    }
    case 'pot': {
      // The body and its bushing stand on the board; the knurled shaft rises from the bushing.
      const zb = 6.8 * k, zu = 10.8 * k, zt = foot.h * k;
      const cx = X(f, 0, 0.9), cy = Y(f, 0, 0.9);
      const body = box(f, 0, 0.9, 4.9, 4.9);
      prism(B, body, 0, zb, { pen: LINEWORK }, out);
      darkTop(B, body, zb, out, [circle(cx, cy, 3.8, segments(B, 3.8))]);
      cylinder(B, cx, cy, 3.5, zb, zu, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.fin, 0.8)) for (const z of [0.25, 0.5, 0.75]) lines(out, 'parts', LINEWORK, [at(circle(cx, cy, 3.51, segments(B, 3.5)), zb + (zu - zb) * z)], true);
      if (s[0] === 1) {
        cylinder(B, cx, cy, 3, zu, zu + 1.5 * k, { pen: LINEWORK }, out);
        knob(B, cx, cy, zu + 1.5 * k, zt, out, f);
      } else cylinder(B, cx, cy, 3, zu, zt, { pen: LINEWORK }, out);
      if (s[0] !== 1 && shows(B.cam, LOD.fin, 1)) {
        for (let i = 0; i < 18; i++) {
          const t = (i / 18) * Math.PI * 2;
          const x = cx + Math.cos(t) * 3.01, y = cy + Math.sin(t) * 3.01;
          out.lines.push({ pen: LINEWORK, layer: 'parts', pts: [x, y, zt - 4.5 * k, x, y, zt] });
        }
        lines(out, 'tops', TOPS, [at(box(f, 0, 0.9, 2.3, 0.35), zt + 0.001)], true);
      }
      if (B.set.leads) for (const pad of foot.pads.slice(0, 3))
        out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, pad.a, -4, 1.2 * k), ...P3(f, pad.a, pad.b, 1.2 * k), ...P3(f, pad.a, pad.b, 0)] });
      break;
    }
    case 'toggle': {
      // A metal body, the nut on its threaded bushing, and the bat leaning one way or the other.
      const zb = 8 * k, zn = 9.2 * k, zt = 13 * k;
      const body = box(f, 0, 0, 4, 3.3);
      prism(B, body, 0, zb, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.terminal, 0.6)) lines(out, 'parts', LINEWORK, [at(box(f, 0, 0, 3.4, 2.7), zb + 0.001)], true);
      const hex: number[] = [];
      for (let i = 0; i < 6; i++) {
        const t = Math.PI / 6 + (i * Math.PI) / 3;
        hex.push(X(f, 3.3 * Math.cos(t), 3.3 * Math.sin(t)), Y(f, 3.3 * Math.cos(t), 3.3 * Math.sin(t)));
      }
      prism(B, hex, zb, zn, { pen: LINEWORK }, out);
      cylinder(B, p.x, p.y, 2.5, zn, zt, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.fin, 0.8)) for (const z of [0.33, 0.66]) lines(out, 'parts', LINEWORK, [at(circle(p.x, p.y, 2.51, segments(B, 2.5)), zn + (zt - zn) * z)], true);
      const side = p.seed % 2 ? 1 : -1, lean = (22 * Math.PI) / 180, L = 9.5;
      rod(B, P3(f, 0, 0, zt - 0.4 * k), P3(f, side * L * Math.sin(lean), 0, zt + L * Math.cos(lean) * k), 0.85, 1.25, out);
      break;
    }
    case 'tact-ra': {
      // Lying with its plunger out over the board's edge at +a.
      const z = foot.h * k, body = box(f, -1, 0, 3, 3);
      prism(B, body, 0, z, { pen: LINEWORK }, out);
      const plate = box(f, -1, 0, 2.6, 2.6);
      if (shows(B.cam, LOD.terminal, 0.6)) lines(out, 'parts', LINEWORK, [at(plate, z + 0.001)], true);
      darkTop(B, body, z, out, [plate], TOP_MM * 1.3);
      prism(B, box(f, 3.2, 0, 1.2, 1.25), 0.5 * k, 3 * k, { pen: LINEWORK }, out);
      break;
    }
    case 'cell': {
      // The tray, its end walls and low rails, the cell lying in it with its button at +a and the spring at −a.
      const [L, W, D] = CELLS[s[0] ? 1 : 0];
      const hl = L / 2, hw = W / 2, r = D / 2, wall = 1.2, zf = 1 * k, zc = zf + r;
      const tray = box(f, 0, 0, hl, hw);
      prism(B, tray, 0, zf, { pen: LINEWORK }, out);
      darkTop(B, tray, zf, out, [], TOP_MM * 1.3);
      for (const sgn of [-1, 1]) prism(B, box(f, sgn * (hl - wall / 2), 0, wall / 2, hw), zf, zc + r * 0.5, { pen: LINEWORK }, out);
      for (const sgn of [-1, 1]) prism(B, box(f, 0, sgn * (hw - 0.6), hl - wall, 0.6), zf, zc - r * 0.25, { pen: LINEWORK }, out);
      const a1 = hl - wall - 1, a0 = a1 - (s[0] ? 64.5 : 49.5);
      lying(B, f, a0, a1, r, zc, out);
      lying(B, f, a1, a1 + 1, r * 0.38, zc, out);
      band(B, f, a1 - 2, r, zc, out);
      if (shows(B.cam, LOD.terminal, 0.8)) {
        const aw = -hl + wall, turns = 4, per = segments(B, r * 0.55), pts: number[] = [];
        for (let i = 0; i <= turns * per; i++) {
          const u = i / (turns * per), t = 2 * Math.PI * u * turns, rad = r * (0.6 - 0.25 * u);
          pts.push(...P3(f, aw + (a0 - aw) * u, rad * Math.cos(t), zc + rad * Math.sin(t)));
        }
        lines(out, 'parts', LINEWORK, [pts]);
      }
      break;
    }
    case 'piezo': {
      // A foam ring under the brass disc, the ceramic disc on top, and a wire from each to its pad.
      const cx = X(f, -1.2, 0), cy = Y(f, -1.2, 0);
      const zb = 2 * k, zm = 2.25 * k, zc = 2.5 * k;
      cylinder(B, cx, cy, 9, 0, zb, { pen: LINEWORK, top: false }, out);
      cylinder(B, cx, cy, 10, zb, zm, { pen: LINEWORK }, out);
      const ceramic = circle(cx, cy, 7, segments(B, 7));
      darkTop(B, circle(cx, cy, 10, segments(B, 10)), zm, out, [ceramic], TOP_MM * 1.4);
      cylinder(B, cx, cy, 7, zm, zc, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.terminal, 0.6)) lines(out, 'parts', LINEWORK, [at(circle(cx, cy, 6.4, segments(B, 6.4)), zc + 0.001)], true);
      const joints: [number, number, number][] = [[3.8, -2.54, zc], [7.6, 2.54, zm]];
      joints.forEach(([a, b, z], i) => {
        cylinder(B, X(f, a, b), Y(f, a, b), 0.6, z, z + 0.3 * k, { pen: LINEWORK, cast: false }, out);
        if (!B.set.leads) return;
        const pad = foot.pads[i], pts: number[] = [];
        for (let j = 0; j <= 12; j++) {
          const t = j / 12, aa = a + (pad.a - a) * t, zz = (1 - t) * (1 - t) * (z + 0.3 * k) + 2 * t * (1 - t) * (zc + 1.5 * k);
          pts.push(...P3(f, aa, b, zz));
        }
        out.lines.push({ pen: LINEWORK, layer: 'leads', pts });
      });
      break;
    }
    case 'axial': {
      const [L, D, , type] = s;
      const r = D / 2, zc = r + 0.6 * k;
      lying(B, f, -L / 2, L / 2, r, zc, out);
      if (type === 1) {
        // A black moulded rectifier: dark all over but for its silver cathode band.
        const c = L / 2 - L * 0.22;
        band(B, f, c - 0.35, r, zc, out);
        band(B, f, c + 0.35, r, zc, out);
        lyingDark(B, f, -L / 2, c - 0.35, r, zc, out);
        lyingDark(B, f, c + 0.35, L / 2, r, zc, out);
      } else if (type === 2) {
        // Clear glass with the die's two slugs showing through and a black cathode band.
        const c = L / 2 - L * 0.18;
        if (shows(B.cam, LOD.terminal, 0.6)) {
          lines(out, 'parts', LINEWORK, [[...P3(f, -L / 2 + 0.3, 0, zc), ...P3(f, -0.25, 0, zc)], [...P3(f, 0.25, 0, zc), ...P3(f, c - 0.5, 0, zc)]]);
          lyingDark(B, f, c - 0.3, c + 0.3, r, zc, out);
        }
        band(B, f, c - 0.3, r, zc, out);
        band(B, f, c + 0.3, r, zc, out);
      } else {
        const colours = [0.22, 0.34, 0.46, 0.72];
        for (const c of colours) band(B, f, -L / 2 + L * c, r, zc, out);
      }
      if (B.set.leads) for (const pad of foot.pads) {
        const sgn = Math.sign(pad.a);
        out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, sgn * L / 2, 0, zc), ...P3(f, pad.a - sgn * 0.4, 0, zc), ...P3(f, pad.a, 0, zc - 0.4), ...P3(f, pad.a, 0, 0)] });
      }
      break;
    }
    case 'disc': {
      const [D] = s;
      const r = D / 2, zc = r + 2 * k;
      const g = { x: p.x, y: p.y, ux: f.vx, uy: f.vy, vx: -f.ux, vy: -f.uy };
      lying(B, g, -1.1, 1.1, r, zc, out);
      if (B.set.leads) for (const pad of foot.pads) out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, pad.a, 0, zc - r * 0.6), ...P3(f, pad.a, 0, 0)] });
      break;
    }
    case 'coin': {
      const z = 4.2 * k;
      prism(B, box(f, 0, 0, 10.6, 3.2), 0, z * 0.5, { pen: LINEWORK }, out);
      cylinder(B, p.x, p.y, 10, 0, z * 0.8, { pen: LINEWORK }, out);
      const clip = box(f, 0, 0, 3.5, 10.2);
      prism(B, clip, z * 0.8, z, { pen: LINEWORK }, out);
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts: [...P3(f, -6.5, -1, z * 0.8 + 0.001), ...P3(f, -6.5, 1, z * 0.8 + 0.001)] }, { pen: LINEWORK, layer: 'parts', pts: [...P3(f, -7.5, 0, z * 0.8 + 0.001), ...P3(f, -5.5, 0, z * 0.8 + 0.001)] });
      break;
    }
    case 'valve': {
      // The socket, then the clear bulb with its electrodes held between two micas, silvered at the top by the getter.
      const v = VALVES[s[0] ? 1 : 0], r = v.r, twin = !s[0];
      const zs = 3.5 * k, z0 = zs + 0.2 * k, zt = z0 + v.side * k, hd = r * 0.5 * k;
      const zm0 = z0 + 7 * k, zm1 = zt - 9 * k, zp = zm0 + 0.3 * k;
      cylinder(B, p.x, p.y, v.socket, 0, zs, { pen: LINEWORK }, out);
      const seat = circle(p.x, p.y, r + 0.5, segments(B, r));
      lines(out, 'parts', LINEWORK, [at(seat, zs + 0.001)], true);
      darkTop(B, circle(p.x, p.y, v.socket, segments(B, v.socket)), zs, out, [seat], TOP_MM * 1.3);
      // The pins come up through the pressed stem and gather to the electrodes.
      const stem = v.pinR * 0.62, zstem = z0 + 3.5 * k;
      glassy(out, (g) => prism(B, circle(p.x, p.y, stem, segments(B, stem)), z0, zstem, { pen: LINEWORK, shade: false, cast: false }, g));
      if (B.set.leads && shows(B.cam, LOD.pin, v.pinR)) for (const pad of foot.pads)
        out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, pad.a, pad.b, z0), ...P3(f, pad.a * 0.85, pad.b * 0.85, zstem), ...P3(f, pad.a * 0.5, pad.b * 0.45, zm0)] });
      const mica = rounded(p.x, p.y, f.ux, f.uy, r * 0.8, r * 0.5, r * 0.32, 4);
      // The micas are clear enough to see the electrodes through.
      glassy(out, (g) => prism(B, mica, zm0, zp, { pen: LINEWORK, shade: false }, g));
      glassy(out, (g) => prism(B, mica, zm1, zm1 + 0.3 * k, { pen: LINEWORK, shade: false }, g));
      // Side rods that hold the micas apart.
      for (const a of [-r * 0.66, r * 0.66]) lines(out, 'parts', LINEWORK, [[...P3(f, a, 0, zstem), ...P3(f, a, 0, zm1 + 1.2 * k)]]);
      // Each anode: a dark box pressed with two ribs, its wings along b, the cathode standing up out of it.
      const ph = twin ? r * 0.13 : r * 0.2, pw = r * 0.3;
      for (const a of twin ? [-r * 0.32, r * 0.32] : [0]) {
        const plate = box(f, a, 0, ph, pw);
        prism(B, box(f, a, 0, 0.12, pw + 0.9), zp, zm1 - 0.3 * k, { pen: LINEWORK, shade: false }, out);
        prism(B, plate, zp, zm1, { pen: LINEWORK }, out);
        darkSides(B, plate, zp, zm1, out);
        if (shows(B.cam, LOD.terminal, 1)) for (const t of [0.3, 0.7]) lines(out, 'parts', LINEWORK, [at(box(f, a, 0, ph + 0.02, pw + 0.02), zp + (zm1 - zp) * t)], true);
        cylinder(B, X(f, a, 0), Y(f, a, 0), 0.45, zm1 + 0.3 * k, zm1 + 1.6 * k, { pen: LINEWORK }, out);
      }
      // The getter's dish on its wire, below the flash it fired onto the glass.
      const gb = r * 0.42, zg = zm1 + 2.2 * k;
      lines(out, 'parts', LINEWORK, [[...P3(f, 0, gb, zm1 + 0.3 * k), ...P3(f, 0, gb, zg)]]);
      cylinder(B, X(f, 0, gb), Y(f, 0, gb), 1.5, zg, zg + 0.5 * k, { pen: LINEWORK }, out);
      bulb(B, p.x, p.y, r, z0, zt, hd, zg, out);
      break;
    }
    case 'nixie': {
      // A clear bulb on its leads; inside, the stack of wire digits behind a mesh anode, the lit one glowing in copper.
      const top = !!s[1], N = NIXIES[top ? 1 : 0], r = N.r;
      const zb = N.stand * k, zt = zb + N.side * k, hd = N.dome * k;
      legs(B, f, foot.pads, zb, out);
      const [u, w] = facingAxes(B);
      const Q = (du: number, dw: number, z: number) => [p.x + u[0] * du + w[0] * dw, p.y + u[1] * du + w[1] * dw, z];
      const zm0 = zb + 4 * k;
      // The mica the stack stands on is clear enough to see through.
      glassy(out, (g) => prism(B, rounded(p.x, p.y, u[0], u[1], r * 0.72, r * 0.5, 1.6, 4), zm0, zm0 + 0.4 * k, { pen: LINEWORK, shade: false }, g));
      if (B.set.leads) for (const pad of foot.pads)
        out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, pad.a, pad.b, zb), ...P3(f, pad.a * 0.8, pad.b * 0.8, zm0)] });
      // The digits stack in the order the cathodes really do; the lit one and the one behind it are drawn.
      const ORDER = [1, 6, 2, 7, 5, 0, 4, 9, 8, 3];
      const lit = s.length ? s[0] % 10 : p.seed % 10, i0 = ORDER.indexOf(lit);
      const hgt = top ? r * 1.35 : 17;
      // A glyph as wire; the lit one twice, side by side, so it reads as glowing.
      const glyph = (i: number, pen: number, place: (x: number, y: number) => number[]) => {
        const glow = pen === COPPER && shows(B.cam, LOD.terminal, 0.5) ? [-0.13, 0.13] : [0];
        for (const stroke of letter(String(ORDER[i]), 0, 0, { h: hgt, align: 'center' })) {
          const st = corners(stroke, 'curved', hgt * 0.08);
          for (const d of glow) {
            const pts: number[] = [];
            for (let j = 0; j < st.length; j += 2) pts.push(...place(st[j] * 0.85 + d, -st[j + 1] - hgt / 2));
            out.lines.push({ pen, layer: 'parts', pts });
          }
        }
      };
      // The mesh is a fine veil over the digits: drawn in the shadow pen, and open on paper.
      const mesh = spaced(B.cam, 1.7, 2.6);
      const veil = (pts: number[]) => out.lines.push({ pen: SHADOWS, layer: 'parts', pts });
      if (top) {
        // Read from above: digits lie in layers under a flat mesh, the first cathode nearest it.
        const zs = zt - 2.5 * k;
        // A backing disc behind the last cathode screens the pins and copper below the stack.
        cylinder(B, p.x, p.y, r * 0.72, zs - 11.4 * k, zs - 11 * k, { pen: LINEWORK }, out);
        for (const du of [-r * 0.62, r * 0.62]) lines(out, 'parts', LINEWORK, [[...Q(du, 0, zm0 + 0.4 * k), ...Q(du, 0, zs)]]);
        if (shows(B.cam, LOD.marking, 4)) glyph(i0, COPPER, (x, y) => Q(x, -y, zs - (3 + i0 * 0.8) * k));
        // The mesh: a ring round a weave of fine wires a little above the digits.
        const R = r * 0.78, ring = circle(p.x, p.y, R, segments(B, R));
        lines(out, 'parts', LINEWORK, [at(ring, zs)], true);
        if (shows(B.cam, LOD.fin, 1.0)) {
          const [ax, ay] = u;
          for (let c = -R + mesh / 2; c < R; c += mesh) {
            const h = Math.sqrt(R * R - c * c);
            veil([p.x - ay * c - ax * h, p.y + ax * c - ay * h, zs + 0.3 * k, p.x - ay * c + ax * h, p.y + ax * c + ay * h, zs + 0.3 * k]);
          }
        }
      } else {
        // Read from the side: digits stand one behind another, the mesh in front of them as upright wires.
        const zm1 = zb + 34 * k, mid = (zm0 + zm1) / 2;
        const backing = rounded(0, 0, 1, 0, 5.7, 11, 1, 3);
        const shield: number[] = [];
        for (let i = 0; i < backing.length; i += 2) shield.push(...Q(backing[i], -3.1, mid + backing[i + 1] * k));
        out.faces.push([shield]);
        lines(out, 'parts', LINEWORK, [shield], true);
        for (const du of [-5.6, 5.6]) lines(out, 'parts', LINEWORK, [[...Q(du, 0, zm0 + 0.4 * k), ...Q(du, 0, zm1)]]);
        glassy(out, (g) => prism(B, rounded(p.x, p.y, u[0], u[1], 6.4, 3.2, 1.4, 4), zm1, zm1 + 0.4 * k, { pen: LINEWORK, shade: false }, g));
        if (shows(B.cam, LOD.marking, 4))
          for (const [i, pen] of [[i0 + 1, SHADOWS], [i0, COPPER]] as const)
            if (i < ORDER.length && (pen === COPPER || shows(B.cam, LOD.lead, 0.5))) glyph(i, pen, (x, y) => Q(x, 1.9 - i * 0.42, mid + y * k));
        const front = 2.7, W = 5.2;
        lines(out, 'parts', LINEWORK, [[...Q(-W, front, zm0 + 0.4 * k), ...Q(-W, front, zm1)], [...Q(W, front, zm0 + 0.4 * k), ...Q(W, front, zm1)]]);
        if (shows(B.cam, LOD.fin, 1.0)) {
          for (let x = -W + mesh; x < W - mesh / 2; x += mesh) veil([...Q(x, front, zm0 + 0.4 * k), ...Q(x, front, zm1)]);
        }
      }
      bulb(B, p.x, p.y, r, zb, zt, hd, null, out);
      break;
    }
    case 'vfd': {
      // A flat glass envelope on its leads: the digits' phosphor on a dark base, a grid over each, filaments above.
      const zb = VFD.stand * k, zt = VFD.top * k, zs = zb + 1.2 * k;
      const env = rounded(p.x, p.y, f.ux, f.uy, VFD.hl, VFD.hw, 2, 4);
      glassy(out, (g) => prism(B, env, zb, zt, { pen: LINEWORK, shade: false, cast: false }, g));
      const sub = box(f, 0, 0, VFD.hl - 1, VFD.hw - 1);
      prism(B, sub, zb, zs, { pen: LINEWORK, shade: false }, out);
      // Read along +a or −a, whichever runs left to right, as package markings do.
      const da = B.cam.cb * f.ux - B.cam.sb * f.uy >= 0 ? 1 : -1;
      const n = 8, cell = ((VFD.hl - 5) * 2) / n, dh = (VFD.hw - 3.2) * 2;
      const windows: number[][] = [];
      const showDigits = shows(B.cam, LOD.marking, dh * 0.7 * B.cam.sa);
      const showWindows = shows(B.cam, LOD.terminal, cell * 0.55 * 0.16);
      const grid = spaced(B.cam, 1.65, 2.6);
      for (let i = 0; i < n; i++) {
        const ca = (i + 0.5 - n / 2) * cell;
        const digit = Math.floor(hash(p.seed, i, 4157) * 10);
        const toBoard = (ring: number[], z: number) => {
          const pts: number[] = [];
          for (let j = 0; j < ring.length; j += 2) pts.push(...P3(f, (ca + ring[j]) * da, ring[j + 1] * da, z));
          return pts;
        };
        const gw = cell * 0.46, gh = dh * 0.46, frame = [-gw, -gh, gw, -gh, gw, gh, -gw, gh];
        if (showDigits) {
          windows.push(toBoard(frame, zs).filter((_, j) => j % 3 !== 2));
          for (const [on, ring] of sevenSegments(digit, cell * 0.55, dh * 0.7)) {
            if (showWindows) {
              const seg = toBoard(ring, zs + 0.001);
              out.lines.push({ pen: on ? COPPER : SHADOWS, layer: 'parts', pts: seg, closed: true });
              if (on && B.set.topHatch) hatchFace(B, seg, 28, B.cam.gap(TOP_MM), COPPER, out, 'parts');
            } else if (on) {
              // The two tips of a window give a single phosphor stroke at board scale.
              lines(out, 'parts', COPPER, [toBoard([ring[0], ring[1], ring[6], ring[7]], zs + 0.001)]);
            }
          }
        }
        // The grid over the digit, as a frame with a mesh of fine wires.
        if (showWindows) {
          const gz = zs + 1.4 * k;
          out.lines.push({ pen: SHADOWS, layer: 'parts', pts: toBoard(frame, gz), closed: true });
          if (shows(B.cam, LOD.fin, 0.5)) for (let x = -gw + grid; x < gw; x += grid) out.lines.push({ pen: SHADOWS, layer: 'parts', pts: toBoard([x, -gh, x, gh], gz) });
        }
      }
      darkTop(B, sub, zs, out, windows, TOP_MM * 3);
      // Three filaments the length of the tube, each held by a spring at its ends.
      if (showWindows && shows(B.cam, LOD.terminal, 0.6)) for (const b of [-3, 0, 3]) {
        const zf = zt - 1.4 * k;
        lines(out, 'parts', SHADOWS, [[...P3(f, -VFD.hl + 2, b, zs), ...P3(f, -VFD.hl + 2, b, zf), ...P3(f, VFD.hl - 2, b, zf), ...P3(f, VFD.hl - 2, b, zs)]]);
      }
      // The getter's ring at one end and the sealed exhaust tip on top at the other.
      const ga = X(f, -VFD.hl + 2.2, VFD.hw - 3), gy = Y(f, -VFD.hl + 2.2, VFD.hw - 3);
      cylinder(B, ga, gy, 1.2, zs, zs + 0.6 * k, { pen: LINEWORK }, out);
      darkTop(B, circle(ga, gy, 1.2, segments(B, 1.2)), zs + 0.6 * k, out);
      cylinder(B, X(f, VFD.hl - 4, 0), Y(f, VFD.hl - 4, 0), 1, zt, VFD.h * k, { pen: LINEWORK }, out);
      if (B.set.leads) for (const pad of foot.pads) {
        const sgn = Math.sign(pad.a);
        out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, sgn * (VFD.hl - 0.5), pad.b, zb + 0.6 * k), ...P3(f, pad.a, pad.b, zb + 0.6 * k), ...P3(f, pad.a, pad.b, 0)] });
      }
      break;
    }
    case 'air-variable': {
      // An open frame: two end brackets joined by rails and tie rods, the stator's plates in its lower half and the rotor's turned out of mesh.
      const A = AIR_VARIABLE, zc = A.zc * k, H = A.h * k, hw = A.hw;
      const frame = { pen: LINEWORK } as const;
      for (const a of [A.a0 + 0.4, A.a1 - 0.4]) {
        prism(B, box(f, a, 0, 0.4, hw), 0, 2.2 * k, frame, out);
        for (const sgn of [-1, 1]) prism(B, box(f, a, sgn * (hw - 0.9), 0.4, 0.9), 2.2 * k, H - 1.6 * k, frame, out);
        prism(B, box(f, a, 0, 0.4, hw), H - 1.6 * k, H, frame, out);
        // A bridge across each end carries the shaft bearing.
        prism(B, box(f, a, 0, 0.4, hw - 1.8), zc - 1.3 * k, zc + 1.3 * k, frame, out);
      }
      const am = (A.a0 + A.a1) / 2, al = (A.a1 - A.a0) / 2 - 0.8;
      for (const sgn of [-1, 1]) {
        prism(B, box(f, am, sgn * (hw - 0.9), al, 0.9), 0, 1.6 * k, frame, out);
        rod(B, P3(f, A.a0 + 0.8, sgn * (hw - 0.9), H - 0.8 * k), P3(f, A.a1 - 0.8, sgn * (hw - 0.9), H - 0.8 * k), 0.55, 0.55, out);
        // The stator's insulated rods.
        rod(B, P3(f, A.a0 + 0.8, sgn * A.R * 0.8, zc - A.R * 0.5 * k), P3(f, A.a1 - 0.8, sgn * A.R * 0.8, zc - A.R * 0.5 * k), 0.6, 0.6, out);
      }
      rod(B, P3(f, A.a0 + 0.8, 0, zc), P3(f, A.a1 - 0.8, 0, zc), 1, 1, out);
      // The bushing and the shaft, out at +a, with its knurls and a slot for a screwdriver.
      lying(B, f, A.a1, A.a1 + 2.2, 3.2, zc, out);
      lying(B, f, A.a1 + 2.2, A.shaft, 2, zc, out);
      if (shows(B.cam, LOD.fin, 0.8)) for (let i = 0; i < 16; i++) {
        const t = (i / 16) * Math.PI * 2;
        lines(out, 'parts', LINEWORK, [[...P3(f, A.a1 + 3.5, Math.cos(t) * 2.01, zc + Math.sin(t) * 2.01), ...P3(f, A.shaft, Math.cos(t) * 2.01, zc + Math.sin(t) * 2.01)]]);
      }
      lines(out, 'parts', LINEWORK, [[...P3(f, A.shaft + 0.01, -1.4, zc), ...P3(f, A.shaft + 0.01, 1.4, zc)]]);
      // Plates alternate rotor and stator, as far apart on paper as the pen allows.
      const turn = (0.22 + 0.6 * hash(p.seed, 91)) * Math.PI;
      const gap = spaced(B.cam, 0.7, 1.1), i0 = A.a0 + 1.6, i1 = A.a1 - 1.6;
      const count = Math.floor((i1 - i0) / gap) + 1;
      const steps = segments(B, A.R) >> 1;
      for (let i = 0; i < count; i++) {
        const a = i0 + (i1 - i0 - (count - 1) * gap) / 2 + i * gap, rotor = i % 2 === 0;
        const [R, from] = rotor ? [A.R, Math.PI + turn] : [A.R + 0.3, Math.PI];
        const ring: number[] = [];
        for (let j = 0; j <= steps; j++) { const t = from + (j / steps) * Math.PI; ring.push(...P3(f, a, R * Math.cos(t), zc + R * Math.sin(t) * k)); }
        // The rotor meets the spindle. The fixed plates have a cut-out around it.
        if (!rotor) for (let j = steps; j >= 0; j--) { const t = from + (j / steps) * Math.PI; ring.push(...P3(f, a, A.R * 0.3 * Math.cos(t), zc + A.R * 0.3 * Math.sin(t) * k)); }
        out.faces.push([ring]);
        lines(out, 'parts', LINEWORK, [ring], true);
      }
      legs(B, f, foot.pads, 0.6 * k, out);
      break;
    }
    case 'core-memory': {
      // A frame on two pin strips, its window strung with wires and a ferrite core at every crossing, turned one way and the other.
      const c = coreMemory(s[0]), win = (c.n * c.pitch) / 2, zp = c.zp * k, zf = zp + 1.6 * k, zw = zp + 0.8 * k;
      const rim = (c.half - win) / 2;
      for (const sgn of [-1, 1]) {
        const strip = box(f, sgn * (c.half - 1.4), 0, 1.25, c.half - 0.3);
        prism(B, strip, 0, 2.5 * k, { pen: LINEWORK }, out);
        darkTop(B, strip, 2.5 * k, out);
        prism(B, box(f, 0, sgn * (win + rim), c.half, rim), zp, zf, { pen: LINEWORK }, out);
        prism(B, box(f, sgn * (win + rim), 0, rim, win), zp, zf, { pen: LINEWORK }, out);
      }
      legs(B, f, foot.pads, zp, out);
      const at2 = (i: number) => (i - (c.n - 1) / 2) * c.pitch;
      if (!shows(B.cam, LOD.terminal, c.core * 2)) {
        // Too fine to draw core by core: the window as a dark weave.
        if (B.set.topHatch) for (const ang of [TOP_ANGLE, TOP_ANGLE - 90]) hatchFace(B, at(box(f, 0, 0, win, win), zw), ang, B.cam.gap(TOP_MM * 1.2), TOPS, out, 'tops');
        break;
      }
      const wires: number[][] = [];
      for (let i = 0; i < c.n; i++) {
        wires.push([...P3(f, -win, at2(i), zw), ...P3(f, win, at2(i), zw)], [...P3(f, at2(i), -win, zw), ...P3(f, at2(i), win, zw)]);
      }
      // The sense wire threads each core square to its face, doubling back inside the frame at each row end.
      const bend = c.pitch * 0.32;
      if (shows(B.cam, LOD.lead, 2 * bend * B.cam.sa)) {
        const sense: number[] = [];
        for (let j = 0; j < c.n; j++) {
          const dir = j % 2 ? -1 : 1;
          for (let col = 0; col < c.n; col++) {
            const i = dir > 0 ? col : c.n - 1 - col;
            const db = (i + j) % 2 ? bend : -bend;
            if (!col) sense.push(...P3(f, -dir * (win + rim), at2(j) - dir * db, zw));
            sense.push(...P3(f, at2(i) - dir * bend, at2(j) - dir * db, zw), ...P3(f, at2(i) + dir * bend, at2(j) + dir * db, zw));
            if (col === c.n - 1) sense.push(...P3(f, dir * (win + rim), at2(j) + dir * db, zw));
          }
        }
        lines(out, 'parts', COPPER, [sense]);
      }
      lines(out, 'parts', LINEWORK, wires);
      const m = Math.max(8, segments(B, c.core) >> 1);
      for (let i = 0; i < c.n; i++)
        for (let j = 0; j < c.n; j++) {
          const sgn = (i + j) % 2 ? 1 : -1, ea = Math.SQRT1_2, eb = -sgn * Math.SQRT1_2;
          const ring = (rr: number) => {
            const pts: number[] = [];
            for (let q = 0; q < m; q++) {
              const t = (q / m) * Math.PI * 2;
              pts.push(...P3(f, at2(i) + rr * Math.cos(t) * ea, at2(j) + rr * Math.cos(t) * eb, zw + rr * Math.sin(t) * k));
            }
            return pts;
          };
          const outer = ring(c.core), inner = ring(c.core * 0.55);
          const across = Math.abs((f.ux * eb - f.vx * ea) * B.cam.sb + (f.uy * eb - f.vy * ea) * B.cam.cb) * B.cam.ca;
          const rims = shows(B.cam, LOD.terminal, c.core * 1.1 * across * Math.min(1, k)) ? [outer, inner] : [outer];
          out.faces.push(rims);
          lines(out, 'parts', LINEWORK, rims, true);
        }
      break;
    }
    case 'air-coil': {
      // Bare wire wound in a helix, both ends running out along its axis and bent down into the board.
      const c = airCoil(s), zc = c.r + c.wire + 1 * k, z0 = zc - c.r;
      const path: number[] = [];
      if (B.set.leads) path.push(...P3(f, -c.lead, 0, 0), ...P3(f, -c.lead, 0, z0), ...P3(f, -c.half - 0.4, 0, z0));
      const per = Math.max(12, segments(B, c.r));
      for (let i = 0; i <= c.turns * per; i++) {
        const u = i / (c.turns * per), t = -Math.PI / 2 + u * c.turns * Math.PI * 2;
        path.push(...P3(f, -c.half + u * c.half * 2, c.r * Math.cos(t), zc + c.r * Math.sin(t)));
      }
      if (B.set.leads) path.push(...P3(f, c.half + 0.4, 0, z0), ...P3(f, c.lead, 0, z0), ...P3(f, c.lead, 0, 0));
      wire(B, path, c.wire, out);
      break;
    }
    case 'die': {
      // A bare die on its fillet of glue: its blocks on top, a wire from each bond pad to its finger. Or sealed under a black glob.
      const [S, , glob] = s, h = S / 2, zd = 0.4 * k;
      if (glob) {
        const R = h + 1.4, zh = 1.4 * k;
        dome(B, p.x, p.y, R, 0, zh, out);
        const rim = circle(p.x, p.y, R, segments(B, R));
        lines(out, 'parts', LINEWORK, [at(rim, 0)], true);
        out.casts.push({ ring: rim, h: zh });
        if (B.set.topHatch) {
          const gap = B.cam.gap(TOP_MM * (1.6 - 0.7 * tone)) / B.cam.s;
          for (let b = -R + gap / 2; b < R; b += gap) {
            const half = Math.sqrt(R * R - b * b), pts: number[] = [];
            for (let j = 0; j <= 12; j++) {
              const t = Math.PI * j / 12;
              pts.push(...P3(f, -half * Math.cos(t), b, zh * (half / R) * Math.sin(t) + 0.002));
            }
            out.lines.push({ pen: TOPS, layer: 'tops', pts });
          }
        }
        break;
      }
      lines(out, 'parts', LINEWORK, [at(rounded(p.x, p.y, f.ux, f.uy, h + 0.25, h + 0.25, 0.2, 2), 0.01)], true);
      const top = box(f, 0, 0, h, h);
      prism(B, top, 0.03, zd, { pen: LINEWORK }, out);
      // Blocks on the die: split again and again, some hatched fine like memory, some coarse like logic.
      const core = h - 0.55, blocks: [number, number, number, number][] = [[-core, -core, core, core]];
      for (let i = 0; i < 4; i++) {
        const at0 = blocks.findIndex((b) => Math.max(b[2] - b[0], b[3] - b[1]) > S * 0.25);
        if (at0 < 0) break;
        const [a0, b0, a1, b1] = blocks.splice(at0, 1)[0];
        const t = 0.35 + 0.3 * hash(p.seed, i, 4211);
        if (a1 - a0 > b1 - b0) blocks.push([a0, b0, a0 + (a1 - a0) * t - 0.1, b1], [a0 + (a1 - a0) * t + 0.1, b0, a1, b1]);
        else blocks.push([a0, b0, a1, b0 + (b1 - b0) * t - 0.1], [a0, b0 + (b1 - b0) * t + 0.1, a1, b1]);
      }
      if (shows(B.cam, LOD.terminal, S * 0.2)) blocks.forEach(([a0, b0, a1, b1], i) => {
        const ring = box(f, (a0 + a1) / 2, (b0 + b1) / 2, (a1 - a0) / 2, (b1 - b0) / 2);
        lines(out, 'tops', LINEWORK, [at(ring, zd + 0.001)], true);
        const style = hash(p.seed, i, 4219);
        if (B.set.topHatch && style < 0.7) hatchFace(B, at(ring, zd), style < 0.35 ? TOP_ANGLE : TOP_ANGLE - 90, B.cam.gap(TOP_MM * (style < 0.35 ? 0.8 : 1.5)), TOPS, out, 'tops');
      });
      // Bond pads round the die's edge, and a wire looping from each over the edge to its finger.
      const n = foot.pads.length / 4, dp = (S - 1.1) / Math.max(1, n - 1), inset = h - 0.28;
      const showPads = shows(B.cam, LOD.lead, dp), showWires = B.set.leads && shows(B.cam, LOD.lead, DIE_PITCH);
      for (const pad of foot.pads) {
        const [oa, ob] = pad.out!;
        const along = (oa ? pad.b : pad.a) * (dp / DIE_PITCH);
        const da = oa ? oa * inset : along, db = oa ? along : ob * inset;
        if (showPads) lines(out, 'tops', LINEWORK, [at(box(f, da, db, 0.11, 0.11), zd + 0.002)], true);
        if (!showWires) continue;
        const fa = pad.a - oa * 0.15, fb = pad.b - ob * 0.15, pts: number[] = [...P3(f, da, db, zd)];
        for (let j = 1; j <= 10; j++) {
          const t = j / 10;
          pts.push(...P3(f, da + (fa - da) * t, db + (fb - db) * t, zd + 0.55 * k * Math.sin(Math.PI * Math.min(1, t * 1.6) / 2) * (1 - t * t) + (0.02 - zd) * t * t));
        }
        out.lines.push({ pen: LINEWORK, layer: 'leads', pts });
      }
      break;
    }
    case 'dekatron': {
      // The socket and the bakelite octal base, then the bulb: a crown of thirty cathode wires round
      // a disc anode near the top, read through the dome, the one the count stands at glowing.
      const D = DEKATRON, r = D.r;
      const zs = 3.5 * k, zb = zs + D.baseH * k, zt = zb + D.side * k, hd = r * 0.45 * k;
      cylinder(B, p.x, p.y, D.socket, 0, zs, { pen: LINEWORK }, out);
      const baseRing = circle(p.x, p.y, D.base, segments(B, D.base));
      darkTop(B, circle(p.x, p.y, D.socket, segments(B, D.socket)), zs, out, [baseRing], TOP_MM * 1.3);
      prism(B, baseRing, zs, zb, { pen: LINEWORK, shade: false }, out);
      darkSides(B, baseRing, zs, zb, out);
      // A short clear stem, and three rods up from it to the mica the crown stands on.
      const zm = zt - 5 * k, zk = zm + 3 * k, stem = 3.2, Rk = r * 0.66;
      glassy(out, (g) => prism(B, circle(p.x, p.y, stem, segments(B, stem)), zb, zb + 3 * k, { pen: LINEWORK, shade: false, cast: false }, g));
      glassy(out, (g) => prism(B, circle(p.x, p.y, r * 0.84, segments(B, r)), zm, zm + 0.3 * k, { pen: LINEWORK, shade: false, cast: false }, g));
      for (let i = 0; i < 3; i++) {
        const t = (i / 3) * Math.PI * 2 + Math.PI / 6, x = p.x + Math.cos(t) * r * 0.76, y = p.y + Math.sin(t) * r * 0.76;
        lines(out, 'parts', LINEWORK, [[x, y, zb + 2 * k, x, y, zm]]);
      }
      // The anode: a disc on a wire in the middle of the crown.
      const ra = Rk * 0.4;
      lines(out, 'parts', LINEWORK, [[p.x, p.y, zm + 0.3 * k, p.x, p.y, zk - 0.4 * k]]);
      cylinder(B, p.x, p.y, ra, zk - 0.4 * k, zk, { pen: LINEWORK }, out);
      // Each wire stands up from the mica and turns in towards the anode, so the crown reads as a
      // ring of spokes; every third is a cathode that carries the count, reaching further in than
      // the guides between.
      const lit = Math.round(s[0] ?? 0) % 30;
      const showWires = shows(B.cam, LOD.terminal, (2 * Math.PI * Rk) / 30);
      for (let i = 0; i < 30; i++) {
        const t = (i / 30) * Math.PI * 2 + Math.PI / 2, c = Math.cos(t), sn = Math.sin(t);
        const inner = ra + (i % 3 ? 1.6 : 0.9);
        const wire = (dr: number) => [p.x + c * (Rk + dr), p.y + sn * (Rk + dr), zm + 0.3 * k, p.x + c * (Rk + dr), p.y + sn * (Rk + dr), zk, p.x + c * inner, p.y + sn * inner, zk];
        if (i === lit) {
          // The glow: the wire in the copper pen twice, so it reads as lit, and a spot of glow round
          // its inner end, filled with rings as close as the pen allows.
          for (const dr of shows(B.cam, LOD.terminal, 0.5) ? [-0.12, 0.12] : [0]) out.lines.push({ pen: COPPER, layer: 'parts', pts: wire(dr) });
          const gx = p.x + c * (inner + 0.4), gy = p.y + sn * (inner + 0.4), ring = spaced(B.cam, 0.25, 0.45);
          for (let hr = 1.5; hr > ring / 2; hr -= ring) out.lines.push({ pen: COPPER, layer: 'parts', pts: at(circle(gx, gy, hr, 16), zk + 0.05), closed: true });
        } else if (showWires) out.lines.push({ pen: LINEWORK, layer: 'parts', pts: wire(0) });
      }
      if (!showWires) lines(out, 'parts', LINEWORK, [at(circle(p.x, p.y, Rk, segments(B, Rk)), zk)], true);
      bulb(B, p.x, p.y, r, zb, zt, hd, null, out);
      break;
    }
    case 'relay': {
      // Under a clear cover: an upright coil wound in copper on its bobbin, the yoke behind it, the
      // armature over its pole, and a card from the armature to each pole's common spring.
      const R = RELAY, poles = s[0] === 2 ? 2 : 1, H = R.h * k, zb = 1.6 * k;
      const cover = rounded(p.x, p.y, f.ux, f.uy, R.hl, R.hw, 0.8, 3);
      glassy(out, (g) => prism(B, cover, 0, H, { pen: LINEWORK, shade: false, cast: false }, g));
      const base = box(f, 0, 0, R.hl - 0.4, R.hw - 0.4);
      // The base is left light, so what stands on it reads through the cover.
      prism(B, base, 0, zb, { pen: LINEWORK }, out);
      const ca = -R.hl + 8.2, cx = X(f, ca, 0), cy = Y(f, ca, 0);
      const zw0 = zb + 0.8 * k, zw1 = zb + 11 * k, za = zw1 + 1.4 * k;
      cylinder(B, cx, cy, 5.2, zb, zw0, { pen: LINEWORK }, out);
      cylinder(B, cx, cy, 4.5, zw0, zw1, { pen: LINEWORK, top: false }, out);
      cylinder(B, cx, cy, 5.2, zw1, zw1 + 0.7 * k, { pen: LINEWORK }, out);
      cylinder(B, cx, cy, 1.8, zw1 + 0.7 * k, za, { pen: LINEWORK }, out);
      // The winding: a copper ring for every few turns, as close as the pen allows.
      const turn = spaced(B.cam, 0.3 * k, 0.8 / B.cam.ca);
      for (let z = zw0 + turn / 2; z < zw1; z += turn) out.lines.push({ pen: COPPER, layer: 'parts', pts: at(circle(cx, cy, 4.52, segments(B, 4.5)), z), closed: true });
      // The yoke up the back of the coil, and the armature hinged on it, lying over the pole.
      const ay = ca - 5.8;
      prism(B, box(f, ay, 0, 0.4, 3.6), zb, za + 0.7 * k, { pen: LINEWORK }, out);
      const arm1 = ca + 5.6;
      prism(B, box(f, (ay + arm1) / 2, 0, (arm1 - ay) / 2, 2.2), za, za + 0.7 * k, { pen: LINEWORK }, out);
      // Each pole: normally closed, common and normally open springs, silver contacts between them.
      const sa = foot.pads.slice(2, 5).map((pad) => pad.a), zc = zb + 9 * k;
      for (let j = 0; j < poles; j++) {
        const bp = poles === 2 ? (j ? 3.175 : -3.175) : 0, hb = poles === 2 ? 1.3 : 1.7;
        const g: Frame = { ...f, x: X(f, 0, bp), y: Y(f, 0, bp) };
        sa.forEach((a, i) => {
          const z1 = i === 1 ? za - 0.6 * k : zc + 1.8 * k;
          prism(B, box(f, a, bp, 0.14, hb), zb, z1, { pen: LINEWORK }, out);
        });
        if (shows(B.cam, LOD.terminal, 0.6)) {
          const closed = (sa[0] + sa[1]) / 2;
          lying(B, g, sa[0] + 0.14, closed, 0.55, zc, out);
          lying(B, g, closed, sa[1] - 0.14, 0.55, zc, out);
          lying(B, g, sa[1] + 0.14, sa[1] + 0.6, 0.55, zc, out);
          lying(B, g, sa[2] - 0.6, sa[2] - 0.14, 0.55, zc, out);
        }
        // The card: from the armature's free end over the closed spring to the common one.
        prism(B, box(f, (arm1 + sa[1]) / 2, bp, (sa[1] - arm1) / 2 + 0.3, 0.6), za - 0.6 * k, za, { pen: LINEWORK }, out);
      }
      if (poles === 2) prism(B, box(f, arm1, 0, 0.5, 3.8), za - 0.6 * k, za, { pen: LINEWORK }, out);
      break;
    }
    case 'crystal-detector': {
      // An ebonite base with a terminal screw at each end; a brass cup holding a lump of galena, and
      // a pillar whose ball joint carries an arm with an insulated grip, the fine spring of its whisker
      // touching the crystal.
      const D = DETECTOR, zb = D.base * k;
      const base = rounded(p.x, p.y, f.ux, f.uy, D.hl, D.hw, 1.5, 3);
      prism(B, base, 0, zb, { pen: LINEWORK }, out);
      const screws: number[][] = [];
      for (const a of [-D.hl + 2.4, D.hl - 2.4]) {
        const sx = X(f, a, 0), sy = Y(f, a, 0);
        cylinder(B, sx, sy, 1.3, zb, zb + 0.6 * k, { pen: LINEWORK }, out);
        lines(out, 'parts', LINEWORK, [[...P3(f, a, -1, zb + 0.6 * k + 0.001), ...P3(f, a, 1, zb + 0.6 * k + 0.001)]]);
        screws.push(circle(sx, sy, 1.3, segments(B, 1.3)));
      }
      darkTop(B, base, zb, out, screws, TOP_MM * 1.5);
      // The cup, its lip round the metal the crystal is set in.
      const ux = X(f, D.cup, 0), uy = Y(f, D.cup, 0), zc = zb + 3.5 * k;
      cylinder(B, ux, uy, 3.4, zb, zb + 0.8 * k, { pen: LINEWORK }, out);
      cylinder(B, ux, uy, 2.8, zb + 0.8 * k, zc, { pen: LINEWORK }, out);
      lines(out, 'parts', LINEWORK, [at(circle(ux, uy, 2.3, segments(B, 2.3)), zc + 0.001)], true);
      // Galena breaks into cubes: two or three of them, grown into each other.
      let peak = zc, tipA: number = D.cup, tipB = 0;
      for (let i = 0; i < 3; i++) {
        if (i === 2 && hash(p.seed, 6007) < 0.5) break;
        const side = 1.5 + 0.9 * hash(p.seed, i, 6011), turn = hash(p.seed, i, 6013) * Math.PI / 2;
        const da = (hash(p.seed, i, 6017) - 0.5) * 1.6, db = (hash(p.seed, i, 6019) - 0.5) * 1.6;
        const z0 = zc - 0.3 * k + i * 0.25 * k, z1 = z0 + side * k;
        const ct = Math.cos(turn), st = Math.sin(turn);
        const cube = rect(X(f, D.cup + da, db), Y(f, D.cup + da, db), f.ux * ct + f.vx * st, f.uy * ct + f.vy * st, side / 2, side / 2);
        prism(B, cube, z0, z1, { pen: LINEWORK, shade: false }, out);
        darkSides(B, cube, z0, z1, out);
        if (z1 > peak) [peak, tipA, tipB] = [z1, D.cup + da, db];
      }
      // The pillar and its ball.
      const px = X(f, D.post, 0), py = Y(f, D.post, 0), zp = zb + 8.5 * k;
      cylinder(B, px, py, 2.4, zb, zb + 0.8 * k, { pen: LINEWORK }, out);
      cylinder(B, px, py, 1.2, zb + 0.8 * k, zp, { pen: LINEWORK }, out);
      cylinder(B, px, py, 1.9, zp, zp + 0.5 * k, { pen: LINEWORK }, out);
      dome(B, px, py, 1.9, zp + 0.5 * k, 1.9 * k, out);
      // The arm from the ball over the cup, and its grip reaching back the other way.
      const pivot = P3(f, D.post, 0, zp + 1.3 * k), end = P3(f, tipA - 3, tipB * 0.5, peak + 3 * k);
      rod(B, pivot, end, 0.45, 0.45, out);
      const d = [0, 1, 2].map((c) => end[c] - pivot[c]), m = Math.hypot(d[0], d[1], d[2]);
      const back = (t: number) => [0, 1, 2].map((c) => pivot[c] - (d[c] / m) * t);
      rod(B, pivot, back(1.4), 0.45, 0.45, out);
      rod(B, back(1.4), back(4.6), 1.05, 1.05, out);
      // The whisker: a few turns of fine spring, then a straight point down onto the crystal; where
      // the turns would close up on paper, a plain wire.
      const tip = P3(f, tipA - 0.2, tipB, peak + 0.02), coil = 0.8;
      const head = [0, 1, 2].map((c) => end[c] + (tip[c] - end[c]) * 0.55);
      const pts: number[] = [...end];
      if (shows(B.cam, LOD.lead, Math.hypot(head[0] - end[0], head[1] - end[1], head[2] - end[2]) / 4)) {
        const turns = 4, steps = turns * 12;
        for (let i = 1; i <= steps; i++) {
          const u = i / steps, t = u * turns * Math.PI * 2, swing = Math.min(1, u * 8, (1 - u) * 8) * coil;
          const cxw = end[0] + (head[0] - end[0]) * u, cyw = end[1] + (head[1] - end[1]) * u, czw = end[2] + (head[2] - end[2]) * u;
          pts.push(cxw + f.vx * Math.sin(t) * swing, cyw + f.vy * Math.sin(t) * swing, czw + Math.cos(t) * swing * k);
        }
      }
      pts.push(...tip);
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts });
      break;
    }
    case 'ferrite-rod': {
      // A dark ferrite rod in two clips; on it a tuned coil close-wound in copper on a paper former,
      // and a coupling loop of a few turns, their ends down to the board.
      const c = ferriteRod(s), r = c.r, zc = r + 2.6 * k;
      for (const a of [-c.clip, c.clip]) {
        const seat = zc - r * 0.5;
        prism(B, box(f, a, 0, 0.9, r * 0.75), 0, seat, { pen: LINEWORK }, out);
        prism(B, box(f, a, 0, 0.9, r + 0.6), seat - 0.5 * k, seat, { pen: LINEWORK }, out);
        for (const sgn of [-1, 1]) prism(B, box(f, a, sgn * (r + 0.3), 0.9, 0.3), zc - r * 0.5, zc + r * 0.45, { pen: LINEWORK }, out);
      }
      lying(B, f, -c.half, c.half, r, zc, out);
      lyingDark(B, f, -c.half, c.half, r, zc, out);
      const [c0, c1] = c.coil, rf = r + 0.35, rw = rf + 0.3;
      lying(B, f, c0 - 1.5, c1 + 1.5, rf, zc, out);
      lying(B, f, c0, c1, rw, zc, out);
      const n = segments(B, rw), turn = spaced(B.cam, 0.25, 0.8);
      for (let a = c0 + turn / 2; a < c1; a += turn) {
        const pts: number[] = [];
        for (let i = 0; i < n; i++) pts.push(...P3(f, a, Math.cos((i / n) * Math.PI * 2) * (rw + 0.02), zc + Math.sin((i / n) * Math.PI * 2) * (rw + 0.02)));
        out.lines.push({ pen: COPPER, layer: 'parts', pts, closed: true });
      }
      // The coupling loop: a few turns of thicker wire round the rod.
      const [l0, l1] = c.loop, turns = 5, per = Math.max(12, segments(B, r)), lw = 0.3;
      const loop: number[] = [];
      if (B.set.leads) loop.push(...P3(f, l0 + 0.6, -(r + 1.9), 0), ...P3(f, l0 + 0.6, -(r + 1.9), zc * 0.5));
      for (let i = 0; i <= turns * per; i++) {
        const u = i / (turns * per), t = Math.PI + u * turns * Math.PI * 2;
        loop.push(...P3(f, l0 + u * (l1 - l0), (r + lw) * Math.cos(t), zc + (r + lw) * Math.sin(t)));
      }
      if (B.set.leads) loop.push(...P3(f, l1 - 0.6, -(r + 1.9), zc * 0.5), ...P3(f, l1 - 0.6, -(r + 1.9), 0));
      wire(B, loop, lw, out);
      // The tuned coil's ends, from its side down to their pads.
      if (B.set.leads) for (const a of [c0 + 1, c1 - 1]) lines(out, 'leads', LINEWORK, [[...P3(f, a, rw, zc), ...P3(f, a, r + 1.9, zc * 0.5), ...P3(f, a, r + 1.9, 0)]]);
      break;
    }
    case 'spiderweb-coil': {
      const r = s[0], centre = r + 2, spokes = 9, step = 2 * Math.PI / spokes;
      const point = (radius: number, angle: number, b: number) =>
        P3(f, radius * Math.cos(angle), b, (centre + radius * Math.sin(angle)) * k);
      for (const pad of foot.pads) {
        prism(B, box(f, pad.a, 0, 1.4, 2), 0, 1.5 * k, { pen: LINEWORK }, out);
        prism(B, box(f, pad.a, 0, 0.7, 0.5), 1.5 * k, (centre - r * 0.6) * k, { pen: LINEWORK }, out);
      }
      // Each spoke widens at its tip to retain the winding. The gaps show through to the board.
      const former: number[] = [];
      for (let i = 0; i < spokes; i++) {
        const angle = i * step - Math.PI / 2;
        former.push(...point(r * 0.28, angle - step / 2, 0), ...point(r, angle - 0.12, 0), ...point(r, angle + 0.12, 0));
      }
      out.faces.push([former]);
      (out.shade ??= []).push([former]);
      lines(out, 'parts', LINEWORK, [former], true);
      // An odd number of spokes takes successive turns over and under the same arm.
      const turns = Math.max(2, Math.floor(r * 0.57 / spaced(B.cam, 0.8, 1.1)));
      const winding: number[] = [];
      for (let i = 0; i <= turns * spokes; i++) {
        const radius = r * (0.34 + 0.57 * i / (turns * spokes)), angle = i * step - Math.PI / 2;
        const b = i % 2 ? -0.45 : 0.45;
        winding.push(...point(radius, angle - 0.13, b), ...point(radius, angle + 0.13, b));
      }
      lines(out, 'parts', COPPER, [winding]);
      if (B.set.leads) lines(out, 'leads', LINEWORK, [
        [...P3(f, foot.pads[0].a, 0, 1.5 * k), ...winding.slice(0, 3)],
        [...winding.slice(-3), ...P3(f, foot.pads[1].a, 0, 1.5 * k)],
      ]);
      break;
    }
    case 'eprom': {
      const hl = s[0] * 0.635, hw = 6.5, floor = 3.65 * k, z = 4.6 * k;
      const body = chamfered(p.x, p.y, f.ux, f.uy, hl, hw, 0.85);
      prism(B, body, 0.6 * k, 2.1 * k, { pen: LINEWORK }, out);
      const lid = chamfered(p.x, p.y, f.ux, f.uy, hl - 0.15, hw - 0.15, 0.8);
      prism(B, lid, 2.1 * k, z, { pen: LINEWORK, top: false }, out);
      const window = circle(p.x, p.y, 3.8, segments(B, 3.8));
      recessedLid(lid, [window], z, floor, 'parts', out);
      prism(B, box(f, 0, 0, 1.45, 0.95), floor, floor + 0.3 * k, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.lead, 0.65)) {
        for (const side of [-1, 1]) for (const a of [-1, -0.33, 0.33, 1])
          lines(out, 'parts', COPPER, [[...P3(f, a, side * 0.95, 3.95 * k), ...P3(f, a * 1.4, side * 1.5, 4.2 * k), ...P3(f, a * 2, side * 2.35, floor)]]);
      }
      const stamp = print(B, topPlate(B, f, hl * 0.65, 0, hl * 0.3, hw - 1, z), plain(s[0] === 24 ? '2732' : '27256'), out, p.seed);
      darkTop(B, lid, z, out, stamp ? [window, stamp] : [window]);
      leads(B, f, foot.pads, [hl, hw], 1.9 * k, out, 2.54, true);
      break;
    }
    case 'wafer-switch': {
      const decks = s[0], first = -(decks - 1) * 3.81 - 2.54, last = first + (decks - 1) * 7.62;
      const spindle = (a0: number, a1: number, radius: number) =>
        lying(B, f, a0, a1, radius, 8.6 * k, out, LINEWORK, 'parts', k);
      spindle(first - 2, last + 10.8, 1.65);
      prism(B, box(f, last + 4, 0, 0.9, 5), 0, 10.8 * k, { pen: LINEWORK }, out);
      spindle(last + 4.9, last + 7, 3.1);
      for (let i = 0; i < decks; i++) {
        const a = first + i * 7.62;
        spindle(a - 0.65, a + 0.65, 6.9);
        spindle(a - 1.1, a + 1.1, 3.5);
        // Contacts fan round both sides. Each tail bends down to its own drilled pad.
        for (let j = 0; j < 6; j++) {
          const pad = foot.pads[i * 6 + j], side = Math.sign(pad.b), angle = (j % 3 - 1) * 0.85;
          const contact = (radius: number, along: number) => P3(f, a + along, side * radius * Math.cos(angle), (8.6 + radius * Math.sin(angle)) * k);
          const lug = [...contact(6.5, -0.45), ...contact(8.4, -0.45), ...contact(8.4, 0.45), ...contact(6.5, 0.45)];
          out.faces.push([lug]);
          lines(out, 'parts', COPPER, [lug], true);
          if (shows(B.cam, LOD.terminal, 1.2)) {
            // A contact rivet on each face holds the lug. The rotor sweeps one of the six.
            for (const face of [-1, 1]) {
              const along = a + face * 0.66;
              const b = side * 5.35 * Math.cos(angle), z = 8.6 + 5.35 * Math.sin(angle);
              const rivet: number[] = [];
              for (let q = 0; q < 12; q++) {
                const t = q * Math.PI / 6;
                rivet.push(...P3(f, along, b + 0.48 * Math.cos(t), (z + 0.48 * Math.sin(t)) * k));
              }
              lines(out, 'parts', COPPER, [rivet], true);
              if (j === p.seed % 6) lines(out, 'parts', COPPER, [[...contact(2, face * 1.11), ...contact(3.5, face * 1.11), ...contact(4.9, face * 0.67)]]);
            }
          }
          if (B.set.leads) lines(out, 'leads', LINEWORK, [[...contact(8.4, 0), ...P3(f, pad.a, pad.b, (8.6 + 7 * Math.sin(angle)) * k), ...P3(f, pad.a, pad.b, 0)]]);
        }
      }
      break;
    }
    case 'reed-switch': {
      const half = s[0] / 2, r = s[0] * 0.11, z = (1.2 + r) * k;
      glassy(out, (g) => lying(B, f, -half, half, r, z, g, LINEWORK, 'parts', k));
      // The blades overlap at the centre with a narrow air gap between their faces.
      for (const side of [-1, 1]) {
        const blade = box(f, side * (half - 0.65) / 2, 0, (half + 0.65) / 2, r * 0.27);
        const z0 = z + (side * 0.2 - 0.07) * k;
        prism(B, blade, z0, z0 + 0.14 * k, { pen: LINEWORK }, out);
        if (B.set.leads) lines(out, 'leads', LINEWORK, [[...P3(f, side * half, 0, z0), ...P3(f, side * (half + 2.5), 0, z0), ...P3(f, side * (half + 3), 0, z0 - 0.5 * k), ...P3(f, side * (half + 3), 0, 0)]]);
      }
      break;
    }
    case 'humidity-sensor': {
      const hl = s[0] / 2, hw = s[0] * 0.32, z = 2.2 * k;
      leadedBody(B, f, foot.pads, box(f, 0, 0, hl, hw), 1.3 * k, z, out);
      const a = hl - 0.65, b = hw - 0.55, pitch = spaced(B.cam, 0.55, 0.85);
      const fingers = Math.max(2, Math.floor(2 * a / pitch));
      for (const side of [-1, 1]) lines(out, 'parts', COPPER, [[...P3(f, -a, side * b, z), ...P3(f, a, side * b, z)]]);
      for (let i = 0; i < fingers; i++) {
        const x = a * ((i + 0.5) * 2 / fingers - 1), side = i % 2 ? 1 : -1;
        lines(out, 'parts', COPPER, [[...P3(f, x, side * b, z), ...P3(f, x, -side * b * 0.63, z)]]);
      }
      break;
    }
    case 'filament-lamp': {
      const r = s[0] / 2, h = foot.h * k, neck = 0.53 * r;
      cylinder(B, p.x, p.y, neck, 0.12 * h, 0.29 * h, { pen: LINEWORK }, out);
      legs(B, f, foot.pads, 0.18 * h, out);
      // The glass curves more gently towards the seal. Draw the silhouette of each half
      // ellipsoid where its surface normal is square to the camera, leaving the inside clear.
      const [across, towards] = facingAxes(B), outline: number[] = [], n = segments(B, r);
      for (let i = 0; i < n; i++) {
        const t = i * 2 * Math.PI / n, rz = h * (t <= Math.PI ? 0.32 : 0.45);
        const length = Math.hypot(B.cam.ca * rz, B.cam.sa * r);
        const x = r * Math.cos(t), y = -r * r * B.cam.sa * Math.sin(t) / length;
        const z = 0.68 * h + rz * rz * B.cam.ca * Math.sin(t) / length;
        outline.push(p.x + x * across[0] + y * towards[0], p.y + x * across[1] + y * towards[1], z);
      }
      lines(out, 'parts', LINEWORK, [outline], true);
      for (const side of [-1, 1]) lines(out, 'parts', LINEWORK, [[...P3(f, side * neck * 0.72, 0, 0.29 * h), ...P3(f, side * r * 0.58, 0, 0.7 * h)]]);
      const turns = 4, steps = shows(B.cam, LOD.terminal, r * 1.16 / turns) ? turns * 10 : 2;
      const filament: number[] = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps, t = u * turns * 2 * Math.PI;
        const radius = steps > 2 ? r * 0.13 * Math.sin(u * Math.PI) : 0;
        filament.push(...P3(f, (2 * u - 1) * r * 0.58, radius * Math.sin(t), h * (0.7 - 0.05 * Math.sin(u * Math.PI)) + k * radius * Math.cos(t)));
      }
      lines(out, 'parts', COPPER, [filament]);
      break;
    }
    case 'pot-core': {
      const r = s[0] / 2, h = (foot.h - 0.6) * k, lower = h * 0.26, upper = h * 0.77;
      const rim = circle(p.x, p.y, r, segments(B, r));
      cylinder(B, p.x, p.y, r, 0.6 * k, lower, { pen: LINEWORK }, out);
      legs(B, f, foot.pads, 0.6 * k, out);
      cylinder(B, p.x, p.y, r * 0.72, lower, upper, { pen: LINEWORK }, out);
      const turn = spaced(B.cam, 0.45 * k, 0.8 / B.cam.ca);
      for (let z = lower + turn; z < upper; z += turn)
        lines(out, 'parts', COPPER, [at(circle(p.x, p.y, r * 0.725, segments(B, r)), z)], true);
      // Two open sectors expose the winding. The seam runs where the ferrite cups meet.
      for (const start of [-1, Math.PI - 1]) {
        const wall: number[] = [], steps = Math.ceil(segments(B, r) / 3);
        for (const radius of [r, r * 0.77]) for (let i = 0; i <= steps; i++) {
          const t = start + 2 * (radius === r ? i : steps - i) / steps;
          wall.push(X(f, radius * Math.cos(t), radius * Math.sin(t)), Y(f, radius * Math.cos(t), radius * Math.sin(t)));
        }
        prism(B, wall, lower, h / 2, { pen: LINEWORK }, out);
        prism(B, wall, h / 2, upper, { pen: LINEWORK }, out);
      }
      prism(B, rim, upper, h, { pen: LINEWORK, top: false }, out);
      const hole = circle(p.x, p.y, r * 0.22, segments(B, r * 0.22));
      recessedLid(rim, [hole], h, h - 1.1 * k, 'parts', out);
      darkTop(B, rim, h, out, [hole]);
      const offset = r * 0.42, end = r * 0.92;
      for (const side of [-1, 1]) prism(B, box(f, side * end, offset, 0.25, 0.62), 0.35 * k, h, { pen: LINEWORK }, out);
      prism(B, box(f, 0, offset, end + 0.25, 0.62), h, h + 0.6 * k, { pen: LINEWORK }, out);
      break;
    }
    case 'tp':
      break;
  }
  return out;
}

/** The top of a capacitor can: a scored vent and the dark segment that marks the minus side. */
function canTop(B: Build, f: Frame, r: number, z: number, out: Solid, seed: number): void {
  const n = segments(B, r);
  const seg: number[] = [];
  const arc = Math.acos(0.45), steps = Math.ceil(n * arc / Math.PI);
  for (let i = 0; i <= steps; i++) {
    const t = -arc + 2 * arc * i / steps;
    seg.push(X(f, Math.cos(t) * r, Math.sin(t) * r), Y(f, Math.cos(t) * r, Math.sin(t) * r));
  }
  if (B.set.topHatch) hatchFace(B, at(seg, z), TOP_ANGLE, B.cam.gap(TOP_MM), TOPS, out, 'tops');
  out.lines.push({ pen: LINEWORK, layer: 'parts', pts: at(seg, z + 0.001), closed: true });
  if (!shows(B.cam, LOD.vent, r * 2)) return;
  // A cross for most cans, a K or a Y on some makers' larger ones.
  const v = r * 0.55;
  const shape = r > 4 && hash(seed, 77) < 0.4 ? 'K' : 'X';
  const L = (a0: number, b0: number, a1: number, b1: number) => out.lines.push({ pen: LINEWORK, layer: 'parts', pts: [...P3(f, a0, b0, z + 0.002), ...P3(f, a1, b1, z + 0.002)] });
  if (shape === 'X') {
    L(-v * 0.7, 0, v * 0.7, 0);
    L(0, -v * 0.7, 0, v * 0.7);
  } else {
    L(0, -v, 0, v);
    L(0, 0, v * 0.8, v * 0.6);
    L(0, 0, v * 0.8, -v * 0.6);
  }
}

