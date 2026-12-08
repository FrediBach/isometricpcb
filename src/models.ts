/**
 * The parts as solids: bodies, leads, pins, cans, heat sinks and the openings of connectors, in
 * the drawing's style: outlines in linework, dark package tops hatched in the package pen,
 * sides that have their backs to the sun shaded. Sizes follow `footprints.ts`.
 */
import { axes, type Part } from './board';
import { footprint, LED, RES, to92Ring, type LocalPad } from './footprints';
import { letter, measure } from './lettering';
import { LOD, shows } from './lod';
import { hash } from './rng';
import { COPPER, LINEWORK, TOPS, type LayerId } from './settings';
import { at, chamfered, circle, cylinder, hatchFace, newSolid, prism, rect, rounded, segments, shadeRound, type Build, type Solid } from './solid';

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
 * size along a and b, `zl` the height the leads leave the body at.
 */
function leads(B: Build, f: Frame, pads: LocalPad[], edge: [number, number], zl: number, out: Solid, pitch: number, drop = false): void {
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
      lines(out, 'leads', LINEWORK, [[...pt(e0, t0, zl), ...pt(e0 + 0.25, t0, zl), ...pt(drop ? toe : e0 + 0.5, t0, 0.05), ...pt(toe, t0, 0.05), ...pt(toe, t1, 0.05), ...pt(drop ? toe : e0 + 0.5, t1, 0.05), ...pt(e0 + 0.25, t1, zl), ...pt(e0, t1, zl)], [...pt(e0 + 0.25, t0, zl), ...pt(e0 + 0.25, t1, zl)]]);
      continue;
    }
    for (const p of list) {
      const t = along(p), w = width(p) / 2;
      const toe = pos(p) + half(p) * 0.6;
      const knee = drop ? toe : e0 + 0.45;
      const side = (d: number) => [...pt(e0, t + d, zl), ...pt(e0 + 0.2, t + d, zl), ...pt(knee, t + d, 0.06), ...pt(toe, t + d, 0.06)];
      lines(out, 'leads', LINEWORK, [side(-w), side(w), [...pt(toe, t - w, 0.06), ...pt(toe, t + w, 0.06)], [...pt(e0 + 0.2, t - w, zl), ...pt(e0 + 0.2, t + w, zl)]]);
    }
  }
}

/** A moulded package body: a lower block and a slightly smaller top above its parting line, its top hatched dark. */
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
  if (shows(B.cam, LOD.pinOne, r * 2)) {
    const dot = circle(X(f, -hl + inset + r * 2, -hw + inset + r * 2), Y(f, -hl + inset + r * 2, -hw + inset + r * 2), r, segments(B, r));
    out.lines.push({ pen: LINEWORK, pts: at(dot, H * k + 0.001), closed: true, layer: 'tops' });
    holes.push(dot);
  }
  if (p.label) holes.push(...marking(B, f, p.label, hl - inset, hw - inset, H * k, out));
  if (dark) darkTop(B, top, H * k, out, holes);
  return top;
}

/** Lettering on a package top, reading along its longer side and the right way up on the sheet; returns the window it needs. */
function marking(B: Build, f: Frame, text: string, hl: number, hw: number, z: number, out: Solid): number[][] {
  if (!B.set.topHatch) return [];
  const lines2 = text.split('\n');
  const across = hw < hl * 0.7;
  const room = across ? hw : Math.min(hl, hw);
  const h = Math.min(room * 0.32, 1.6, (hl * 1.5) / Math.max(1, ...lines2.map((l) => measure(l, 1, 0.4))));
  if (!shows(B.cam, LOD.marking, h)) return [];
  // Read along +a or −a, whichever runs left to right on the sheet.
  const da = B.cam.cb * f.ux - B.cam.sb * f.uy >= 0 ? 1 : -1;
  const L = lines2.length, lead = h * 1.6;
  let wMax = 0;
  lines2.forEach((line, i) => {
    const w = measure(line, h, 0.4);
    wMax = Math.max(wMax, w);
    const base = ((L - 1) / 2 - i) * lead - h / 2;
    for (const s of letter(line, 0, 0, { h, align: 'center', track: 0.4 })) {
      const pts: number[] = [];
      for (let j = 0; j < s.length; j += 2) {
        const a = s[j] * da, b = (base - s[j + 1]) * da;
        pts.push(...P3(f, a, b, z + 0.001));
      }
      out.lines.push({ pen: TOPS, pts, layer: 'tops' });
    }
  });
  const pad = h * 0.45;
  return [box(f, 0, 0, wMax / 2 + pad, (L * lead) / 2 + pad * 0.4)];
}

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
function lying(B: Build, f: Frame, a0: number, a1: number, r: number, zc: number, out: Solid, pen = LINEWORK, layer: LayerId = 'parts'): void {
  const { cam } = B;
  const n = segments(B, r);
  const view = [cam.sb * cam.ca, cam.cb * cam.ca, -cam.sa];
  const ring = (a: number) => {
    const pts: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      pts.push(...P3(f, a, Math.cos(t) * r, zc + Math.sin(t) * r));
    }
    return pts;
  };
  const A = ring(a0), Bn = ring(a1);
  const front: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * Math.PI * 2;
    const nb = Math.cos(t), nz = Math.sin(t);
    front.push(f.vx * nb * view[0] + f.vy * nb * view[1] + nz * view[2] < 0);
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
  out.casts.push({ ring: box(f, (a0 + a1) / 2, 0, (a1 - a0) / 2, r), h: zc + r });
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
    out.faces.push([bottom]);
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
      darkTop(B, top, 2.3 * k, out);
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
      const [sub, mold, H] = s;
      prism(B, box(f, 0, 0, sub / 2, sub / 2), 0.25 * k, 0.65 * k, { pen: LINEWORK }, out);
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
        const t = Math.PI + i * 0.11;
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
      const [S, H, d] = s;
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
      const body = to92Ring(p, 2.4, segments(B, 2.4));
      leadedBody(B, f, foot.pads, body, 1.5 * k, foot.h * k, out);
      darkTop(B, body, foot.h * k, out);
      break;
    }
    case 'film': {
      const body = rounded(p.x, p.y, f.ux, f.uy, 3.6, 1.4, 0.45);
      leadedBody(B, f, foot.pads, body, 0.6 * k, foot.h * k, out);
      marking(B, f, '100N', 3.6, 1.4, foot.h * k, out);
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
      prism(B, box(f, 0, 0, foot.hl - 0.2, 3.1), 0, 2.8 * k, { pen: LINEWORK }, out);
      if (shows(B.cam, LOD.pin, 2.54))
        for (let i = 0; i < s[0]; i++) prism(B, box(f, foot.pads[i].a, i % 2 ? 0.9 : -0.9, 0.65, 0.95), 2.8 * k, foot.h * k, { pen: LINEWORK }, out);
      break;
    }
    case 'toroid': {
      const n = segments(B, 4.5),
        z = foot.h * k;
      const outer = circle(p.x, p.y, 4.5, n),
        inner = circle(p.x, p.y, 2.1, n);
      out.faces.push([at(outer, z), at(inner, z)]);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        out.casts.push({
          ring: [outer[2 * i], outer[2 * i + 1], outer[2 * j], outer[2 * j + 1], inner[2 * j], inner[2 * j + 1], inner[2 * i], inner[2 * i + 1]],
          h: z,
        });
      }
      for (const ring of [outer, inner]) {
        out.lines.push({ pen: LINEWORK, pts: at(ring, z), closed: true }, { pen: LINEWORK, pts: at(ring, 0), closed: true });
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          out.faces.push([
            [ring[i * 2], ring[i * 2 + 1], 0, ring[j * 2], ring[j * 2 + 1], 0, ring[j * 2], ring[j * 2 + 1], z, ring[i * 2], ring[i * 2 + 1], z],
          ]);
        }
      }
      if (shows(B.cam, LOD.terminal, 2.4))
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          out.lines.push({
            pen: TOPS,
            layer: 'tops',
            pts: [...P3(f, 2.1 * Math.cos(a), 2.1 * Math.sin(a), z), ...P3(f, 4.5 * Math.cos(a + 0.18), 4.5 * Math.sin(a + 0.18), z)],
          });
        }
      break;
    }

    case 'header': {
      const [cols, rows] = s;
      const hl = (cols * 2.54) / 2, hw = (rows * 2.54) / 2;
      const base = box(f, 0, 0, hl, hw);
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
      const hw = (n * 2 + 1.9) / 2, z = 6 * k;
      const shell = box(f, 0, 0, 2.25, hw);
      prism(B, shell, 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
      const cavity = box(f, 0.4, 0, 1.6, hw - 0.6);
      out.lines.push({ pen: LINEWORK, layer: 'connectors', pts: at(cavity, z + 0.001), closed: true });
      for (const pad of foot.pads) out.lines.push({ pen: LINEWORK, layer: 'leads', pts: [...P3(f, 0.4, pad.b, z * 0.35), ...P3(f, 0.4, pad.b, z * 0.9)] });
      break;
    }
    case 'terminal': {
      const n = s[0];
      const hw = (n * 5.08) / 2, z = 10 * k;
      prism(B, box(f, 1.8, 0, 2.0, hw), 0, z * 0.62, { pen: LINEWORK, layer: 'connectors' }, out);
      prism(B, box(f, -1.8, 0, 2.0, hw), 0, z, { pen: LINEWORK, layer: 'connectors' }, out);
      const holes: number[][] = [];
      for (const pad of foot.pads) {
        const cx = X(f, -1.8, pad.a), cy = Y(f, -1.8, pad.a);
        const screw = circle(cx, cy, 1.5, segments(B, 1.5));
        out.lines.push({ pen: LINEWORK, layer: 'connectors', pts: at(screw, z + 0.001), closed: true });
        out.lines.push({ pen: LINEWORK, layer: 'connectors', pts: [...P3(f, -2.9, pad.a + 0.4, z + 0.002), ...P3(f, -0.7, pad.a - 0.4, z + 0.002)] });
        holes.push(screw);
        mouth(out, f, 3.8, [opening(pad.a - 1.5, pad.a + 1.5, z * 0.15, z * 0.45)]);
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
      // Standing up on its legs, its metal tab behind, with a finned sink behind that if it runs hot.
      const z0 = 3 * k, zb = 12 * k, zt = 18.5 * k;
      const body = box(f, 0, -0.6, 5, 2.25);
      prism(B, body, z0, zb, { pen: LINEWORK, cast: false }, out);
      darkTop(B, body, zb, out);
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
      const z0 = 0.5, H = 4;
      moulded(B, f, hl, 3.2, z0, H, out, { ...p, label: undefined }, false);
      const top = box(f, 0, 0, hl - 0.18, 3.02);
      const notch: number[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = -Math.PI / 2 + (i / 8) * Math.PI;
        notch.push(X(f, -hl + 0.18 + Math.cos(t) * 0.8, Math.sin(t) * 0.8), Y(f, -hl + 0.18 + Math.cos(t) * 0.8, Math.sin(t) * 0.8));
      }
      out.lines.push({ pen: LINEWORK, layer: 'parts', pts: at(notch, H * k + 0.001) });
      const holes = p.label ? marking(B, f, p.label, hl - 0.18, 3.02, H * k, out) : [];
      darkTop(B, top, H * k, out, [notch, ...holes]);
      leads(B, f, foot.pads, [hl, 3.2], 1.7 * k, out, 2.54, true);
      break;
    }
    case 'axial': {
      const [L, D] = s;
      const r = D / 2, zc = r + 0.6 * k;
      lying(B, f, -L / 2, L / 2, r, zc, out);
      const colours = [0.22, 0.34, 0.46, 0.72];
      for (const c of colours) band(B, f, -L / 2 + L * c, r, zc, out);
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
    case 'tp':
      break;
  }
  return out;
}

/** The top of a capacitor can: a scored vent and the dark segment that marks the minus side. */
function canTop(B: Build, f: Frame, r: number, z: number, out: Solid, seed: number): void {
  const n = segments(B, r);
  const seg: number[] = [];
  const t0 = Math.acos(-0.45);
  for (let i = 0; i <= n / 2; i++) {
    const t = t0 + (i / (n / 2)) * (2 * Math.PI - 2 * t0);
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

/** A part's designator letter. */
export function prefixOf(p: Part): string {
  return footprint(p.kind, p.size).prefix;
}

