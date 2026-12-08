/**
 * The drawing kit for things that stand on the board: solids made of faces for the depth
 * buffer, lines to draw and outlines that cast shadows, and the shapes every part is built
 * from (prisms, cylinders), with shaded sides and hatched tops in the drawing's style.
 */
import type { Camera } from './camera';
import type { ImageHatching } from './image-hatching';
import { LOD, shows } from './lod';
import { SHADOWS, type LayerId, type Settings } from './settings';

/** A 3D polyline in board mm. `on` keeps it to where that face is the nearest. */
export type Line3 = { pen: number; pts: number[]; closed?: boolean; layer?: LayerId; on?: number[][] };
/** A polyline already on the sheet, as x, y and depth triples; `on` keeps it to one face. */
export type Flat = { pen: number; pts: number[]; layer?: LayerId; on?: number[][] };
/** A footprint and the height it stands to, for its cast shadow. */
export type Cast = { ring: number[]; h: number };

/** Something solid: faces for the depth buffer, lines to draw, and outlines that cast shadows. */
export type Solid = {
  layer?: LayerId;
  faces: number[][][];
  lines: Line3[];
  flats: Flat[];
  casts: Cast[];
  /** Faces (rings of 3D triples) that don't stand on the board, whose shadow is their outline projected along the sun. */
  shade?: number[][][];
};

/** What drawing a solid needs: the camera, settings, the light, and the image's tone for hatching. */
export type Build = {
  cam: Camera;
  set: Settings;
  /** Horizontal unit vector pointing towards the sun, in board coordinates. */
  sun: [number, number];
  /** Image tone for hatching, sampled where a surface projects onto the sheet. */
  hatching?: ImageHatching;
};

export function newSolid(layer?: LayerId): Solid {
  return { layer, faces: [], lines: [], flats: [], casts: [] };
}

const CREASE = Math.cos((24 * Math.PI) / 180);
/** Spacing of the hatching on shaded sides, mm. */
export const SHADE_MM = 0.85;
// Interleave whole hatch lines in eighths, so a lighter patch thins evenly.
const RANK = [0.0625, 0.5625, 0.3125, 0.8125, 0.1875, 0.6875, 0.4375, 0.9375];

/** Front-facing: the side's outward normal points down the sheet, towards the viewer (ring counter-clockwise). */
export function facing(B: Build, ax: number, ay: number, bx: number, by: number): boolean {
  const [ux, uy] = B.cam.up;
  return (by - ay) * ux - (bx - ax) * uy < 0;
}

/** Options for a prism: its pen, whether its top is drawn and filled, and whether it casts and shades. */
export type PrismOptions = { pen: number; top?: boolean; topPen?: number; shade?: boolean; cast?: boolean; layer?: LayerId };

/**
 * Sides and an optional flat top over a counter-clockwise footprint ring, from z0 to z1.
 * Only the sides facing the viewer go into the depth buffer; the outline's ends and the
 * folds between two sides in view are drawn upright.
 */
export function prism(B: Build, ring: number[], z0: number, z1: number, o: PrismOptions, out: Solid): void {
  const { cam } = B;
  const p = ring;
  const n = p.length / 2;
  if (n < 3 || z1 - z0 < 1e-4) return;
  const front = new Uint8Array(n);
  const lines: Line3[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ax, ay, bx, by] = [p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]];
    if (!facing(B, ax, ay, bx, by)) continue;
    front[i] = 1;
    out.faces.push([[ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z1]]);
    if (o.shade !== false) shadeSide(B, ax, ay, bx, by, z0, z1, out);
  }
  if (o.top !== false) {
    const top: number[] = [];
    for (let i = 0; i < n; i++) top.push(p[i * 2], p[i * 2 + 1], z1);
    lines.push({ pen: o.topPen ?? o.pen, pts: top, closed: true });
    out.faces.push([top]);
  }
  // The bottom edge of the sides in view.
  let cur: number[] | null = null;
  const start = front.indexOf(0);
  if (start < 0) {
    const all: number[] = [];
    for (let i = 0; i < n; i++) all.push(p[i * 2], p[i * 2 + 1], z0);
    lines.push({ pen: o.pen, pts: all, closed: true });
  } else {
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (front[i]) {
        const j = (i + 1) % n;
        if (!cur) {
          cur = [p[i * 2], p[i * 2 + 1], z0];
          lines.push({ pen: o.pen, pts: cur });
        }
        cur.push(p[j * 2], p[j * 2 + 1], z0);
      } else cur = null;
    }
  }
  for (let i = 0; i < n; i++) {
    const h = (i - 1 + n) % n;
    if (!front[i] && !front[h]) continue;
    const j = (i + 1) % n;
    const e1x = p[i * 2] - p[h * 2], e1y = p[i * 2 + 1] - p[h * 2 + 1];
    const e2x = p[j * 2] - p[i * 2], e2y = p[j * 2 + 1] - p[i * 2 + 1];
    const cos = (e1x * e2x + e1y * e2y) / (Math.hypot(e1x, e1y) * Math.hypot(e2x, e2y) || 1);
    const fold = cos < CREASE && shows(cam, LOD.crease, Math.min(Math.hypot(e1x, e1y), Math.hypot(e2x, e2y)));
    if (fold || front[i] !== front[h]) lines.push({ pen: o.pen, pts: [p[i * 2], p[i * 2 + 1], z0, p[i * 2], p[i * 2 + 1], z1] });
  }
  if (o.layer) for (const l of lines) l.layer = o.layer;
  out.lines.push(...lines);
  if (o.cast !== false) {
    if (z0 <= 0.05) out.casts.push({ ring: p.slice(), h: z1 });
    else (out.shade ??= []).push([p.flatMap((v, i) => (i % 2 ? [v, z1] : [v]))]);
  }
}

/** Hatch a side that has its back to the sun with upright strokes, closer where the image is dark. */
export function shadeSide(B: Build, ax: number, ay: number, bx: number, by: number, z0: number, z1: number, out: Solid): void {
  const { cam, set } = B;
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
  if (!set.shadeWalls || len < 1e-8) return;
  const away = (dx * B.sun[1] - dy * B.sun[0]) / len;
  if (away <= 0.2) return;
  const across = Math.abs(dx * cam.cb - dy * cam.sb);
  const strength = Math.min(1, (away - 0.2) / 0.5);
  let gap = cam.tone(SHADE_MM);
  if (B.hatching) {
    const x = (ax + bx) / 2, y = (ay + by) / 2;
    gap = B.hatching.gap(gap, cam.sx(x, y), cam.sy(x, y, (z0 + z1) / 2));
  }
  const m = Math.floor((across * cam.s * strength) / gap);
  for (let k = 1; k < m; k++) {
    const t = k / m, x = ax + dx * t, y = ay + dy * t;
    out.lines.push({ pen: SHADOWS, layer: 'shadeWalls', pts: [x, y, z0, x, y, z1] });
  }
}

/** A rectangle's corners, counter-clockwise: centre, unit direction of its length, half length and half width. */
export function rect(cx: number, cy: number, ux: number, uy: number, hl: number, hw: number): number[] {
  const vx = -uy, vy = ux;
  return [
    cx - ux * hl - vx * hw, cy - uy * hl - vy * hw,
    cx + ux * hl - vx * hw, cy + uy * hl - vy * hw,
    cx + ux * hl + vx * hw, cy + uy * hl + vy * hw,
    cx - ux * hl + vx * hw, cy - uy * hl + vy * hw,
  ];
}

/** A rectangle with its corners cut by `c`, counter-clockwise. */
export function chamfered(cx: number, cy: number, ux: number, uy: number, hl: number, hw: number, c: number): number[] {
  const vx = -uy, vy = ux;
  const out: number[] = [];
  const P = (a: number, b: number) => out.push(cx + ux * a + vx * b, cy + uy * a + vy * b);
  P(-hl + c, -hw); P(hl - c, -hw); P(hl, -hw + c); P(hl, hw - c); P(hl - c, hw); P(-hl + c, hw); P(-hl, hw - c); P(-hl, -hw + c);
  return out;
}

/** A rectangle with round corners of radius `r`, counter-clockwise, `k` points to each corner. */
export function rounded(cx: number, cy: number, ux: number, uy: number, hl: number, hw: number, r: number, k = 4): number[] {
  r = Math.min(r, hl, hw);
  const vx = -uy, vy = ux;
  const out: number[] = [];
  const corners: [number, number, number][] = [[hl - r, -hw + r, -Math.PI / 2], [hl - r, hw - r, 0], [-hl + r, hw - r, Math.PI / 2], [-hl + r, -hw + r, Math.PI]];
  for (const [a, b, a0] of corners) {
    for (let i = 0; i <= k; i++) {
      const t = a0 + (i / k) * (Math.PI / 2);
      const la = a + Math.cos(t) * r, lb = b + Math.sin(t) * r;
      out.push(cx + ux * la + vx * lb, cy + uy * la + vy * lb);
    }
  }
  return out;
}

/** A circle as a counter-clockwise ring of `n` points. */
export function circle(cx: number, cy: number, r: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return out;
}

/** Points to a circle of radius `r` so that its outline stays smooth on paper. */
export function segments(B: Build, r: number): number {
  return Math.max(10, Math.min(72, Math.round((2 * Math.PI * r * B.cam.s) / 1.1)));
}

/** Options for a cylinder: its pen, whether its top is drawn and filled, and its layer. */
export type CylinderOptions = { pen: number; top?: boolean; topPen?: number; layer?: LayerId; cast?: boolean };

/**
 * An upright cylinder. Its outline, its silhouette and the front of its base are drawn; the side
 * away from the sun is shaded with upright strokes, closer where it turns further from the light.
 */
export function cylinder(B: Build, cx: number, cy: number, r: number, z0: number, z1: number, o: CylinderOptions, out: Solid): void {
  const ring = circle(cx, cy, r, segments(B, r));
  prism(B, ring, z0, z1, { pen: o.pen, top: o.top, topPen: o.topPen, shade: false, layer: o.layer, cast: o.cast }, out);
  shadeRound(B, cx, cy, r, z0, z1, out);
}

/** Shade the front of an upright round surface with upright strokes evenly spaced across the sheet. */
export function shadeRound(B: Build, cx: number, cy: number, r: number, z0: number, z1: number, out: Solid): void {
  const { cam, set } = B;
  if (!set.shadeWalls) return;
  let gap = cam.tone(SHADE_MM);
  if (B.hatching) gap = B.hatching.gap(gap, cam.sx(cx, cy), cam.sy(cx, cy, (z0 + z1) / 2));
  const span = r * cam.s;
  const ex = cam.cb, ey = -cam.sb;
  const [fx, fy] = cam.up;
  const count = Math.floor((2 * span) / gap);
  for (let k = 1; k < count; k++) {
    const u = -span + k * gap;
    const c = u / span;
    const sn = -Math.sqrt(Math.max(0, 1 - c * c));
    const nx = c * ex + sn * fx, ny = c * ey + sn * fy;
    const away = -(nx * B.sun[0] + ny * B.sun[1]);
    const strength = Math.min(1, (away - 0.1) / 0.6);
    if (strength <= RANK[k & 7]) continue;
    const x = cx + nx * r, y = cy + ny * r;
    out.lines.push({ pen: SHADOWS, layer: 'shadeWalls', pts: [x, y, z0, x, y, z1] });
  }
}

/** The plane of a projected face, depth = a·x + b·y + c on the sheet, or null if it is seen edge on. */
function planeOf(B: Build, face: number[]): [number, number, number] | null {
  const { cam } = B;
  const n = face.length / 3;
  const P: number[] = [];
  for (let i = 0; i < n; i++) P.push(cam.sx(face[i * 3], face[i * 3 + 1]), cam.sy(face[i * 3], face[i * 3 + 1], face[i * 3 + 2]), cam.depth(face[i * 3], face[i * 3 + 1], face[i * 3 + 2]));
  let best = 0, i1 = 1, i2 = 2;
  for (let i = 1; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const det = (P[i * 3] - P[0]) * (P[j * 3 + 1] - P[1]) - (P[j * 3] - P[0]) * (P[i * 3 + 1] - P[1]);
      if (Math.abs(det) > Math.abs(best)) [best, i1, i2] = [det, i, j];
    }
  if (Math.abs(best) < 1e-6) return null;
  const [ax, ay, ad] = [P[i1 * 3] - P[0], P[i1 * 3 + 1] - P[1], P[i1 * 3 + 2] - P[2]];
  const [bx, by, bd] = [P[i2 * 3] - P[0], P[i2 * 3 + 1] - P[1], P[i2 * 3 + 2] - P[2]];
  const a = (ad * by - bd * ay) / best;
  const b = (ax * bd - bx * ad) / best;
  return [a, b, P[2] - a * P[0] - b * P[1]];
}

/**
 * Hatch a flat face (a ring of 3D triples) with parallel strokes on the sheet, `angle` degrees
 * from the sheet's x axis and `gap` mm apart, kept to where the face is the nearest thing and
 * out of any `holes` (rings in the face's plane). With image hatching, darker parts of the
 * image get closer strokes.
 */
export function hatchFace(B: Build, face: number[], angle: number, gap: number, pen: number, out: Solid, layer?: LayerId, holes: number[][] = []): void {
  const { cam } = B;
  const plane = planeOf(B, face);
  if (!plane) return;
  const a = (angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const rings = [face, ...holes].map((r) => {
    const n = r.length / 3;
    const us: number[] = [], vs: number[] = [];
    for (let i = 0; i < n; i++) {
      const x = cam.sx(r[i * 3], r[i * 3 + 1]), y = cam.sy(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]);
      us.push(x * ca + y * sa);
      vs.push(-x * sa + y * ca);
    }
    return { us, vs };
  });
  const outer = rings[0];
  const v0 = Math.min(...outer.vs), v1 = Math.max(...outer.vs);
  const um = outer.us.reduce((p, q) => p + q, 0) / outer.us.length;
  const vm = (v0 + v1) / 2;
  if (B.hatching) gap = B.hatching.gap(gap, um * ca - vm * sa, um * sa + vm * ca);
  const [pa, pb, pc] = plane;
  const on = [face];
  for (let v = Math.ceil(v0 / gap) * gap; v <= v1; v += gap) {
    const cuts: number[] = [];
    for (const { us, vs } of rings) {
      const n = us.length;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        if ((vs[i] > v) === (vs[j] > v)) continue;
        cuts.push(us[j] + ((v - vs[j]) / (vs[i] - vs[j])) * (us[i] - us[j]));
      }
    }
    cuts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const pts: number[] = [];
      for (const u of [cuts[k], cuts[k + 1]]) {
        const x = u * ca - v * sa, y = u * sa + v * ca;
        pts.push(x, y, pa * x + pb * y + pc);
      }
      out.flats.push({ pen, pts, layer, on });
    }
  }
}

/** A flat ring at height z as a face ring of 3D triples. */
export function at(ring: number[], z: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < ring.length; i += 2) out.push(ring[i], ring[i + 1], z);
  return out;
}
