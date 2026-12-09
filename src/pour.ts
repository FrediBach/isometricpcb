/**
 * Ground pour as copper planes, the way a CAD tool pours them. The tuned pour field, with the
 * picture's own edges drawn into it, falls into three bands; each band's zone is drawn as a
 * designer draws one, in broad shapes of straight edges; each zone is a plane of its own with a
 * gap to the next, kept clear of the other copper and cleaned as a fab's CAM cleans a pour (no
 * necks too thin to hold copper, no small islands). `render()` fills the planes with even
 * board-space hatching and outlines every edge. The work is done on the paper's pixels.
 */
import type { Board } from './board';
import { cellAt } from './board';
import type { Camera } from './camera';
import { strokeRings } from './geo';
import type { Target } from './image-read';
import { blur } from './image-tone';
import { scan, type Paper } from './raster';

/** Pour field at which each band starts: light, medium and dark. Each lays about the field's own density in hatch lines (0.5, 1 and 2). */
const BANDS = [0.25, 0.75, 1.5];
/** Hatch density of each band, as the share of the usual lines: every other line, every line, and every line crossed. */
export const BAND_DENSITY = [0, 0.5, 1, 1];
/** Least gap on paper, mm, between the pour's edge and the copper it keeps clear of, before Detail and pen width: two pen widths, so edge and copper never run together. */
const EDGE_MM = 0.7;
/**
 * Most a point's pour may rise over its plan cell's. The field is tuned cell by cell; within a
 * cell it is shared out by how dark the picture is at each point against the cell as a whole,
 * which keeps the cell's tone and draws the picture's own edges inside it.
 */
const DETAIL = 3;
/** Picture tones over which the pour fades out: none where the picture is nearly paper, whatever its cell asks. */
const PALE = [0.82, 0.92];
/** Blur of the picture the zones follow, in hatch spacings: its forms, not its grain. */
const SOFT = 0.75;
/** Pixels per hatch spacing the zones are shaped at: they are broad, so a coarse grid does. */
const ZONE_PIXELS = 3;
/** Narrowest part of a zone, in hatch spacings, at a middling form: finer detail of the picture is left to the parts and traces. */
const BROAD = 3;
/** How far a zone's edge may stray from the band it outlines, in hatch spacings, at a middling form. */
const STRAY = 0.7;
/** Edges within this of one of the eight directions, radians, are set on it, at the most angular form. */
const SNAP = (24 * Math.PI) / 180;
/** Narrowest neck of copper kept, in hatch spacings: narrower ones would hold only scraps of lines. */
const NECK = 0.8;
/** Smallest island of copper kept, in hatch spacings squared, however small a pour the style allows. */
const ISLAND = 6;
/** Smallest island the copper cuts off a plane, as a share of the smallest plane. */
const SCRAP = 0.24;
/** Most cuts that split one band's oversized planes, so a tiny largest area can't run away. */
const CUTS = 400;

/**
 * How the planes are shaped, from the settings: `form` from organic (0) to only 45° and 90°
 * edges in broad, simple shapes (1); `round`, the radius their corners are rounded to; `least`
 * and `most`, the smallest and largest plane. Lengths are sheet mm, areas sheet mm².
 */
export type PourStyle = { form: number; round: number; least: number; most: number };
/** Angle the shadows are hatched at on the sheet, degrees, which the pour keeps well away from. */
const SHADOW_ANGLE = 62;

/** Size of the planes' pixels, in pen widths: fine enough for their edges, which keep two pen widths from other copper. */
const PIXEL = 0.8;

/** Pixels over part of the sheet: a width and height, pixels per mm and the top-left corner in sheet mm. */
type Grid = { W: number; H: number; ppm: number; x0: number; y0: number };
/** The pour's planes: each pixel's band, 0 for none, 1 to 3 from light to dark. */
export type Planes = Grid & { level: Uint8Array };

/** The band of the planes at a sheet position. */
export function bandAt(p: Planes, sx: number, sy: number): number {
  const x = Math.floor((sx - p.x0) * p.ppm), y = Math.floor((sy - p.y0) * p.ppm);
  return x < 0 || y < 0 || x >= p.W || y >= p.H ? 0 : p.level[y * p.W + x];
}

/** Fill board rings into a grid's mask where they show on the sheet: together, even-odd, so holes stay open. */
function fillRings(g: Grid, cam: Camera, mask: Uint8Array, rings: number[][]): void {
  const P = rings.map((r) => {
    const out = new Array<number>(r.length);
    for (let i = 0; i < r.length; i += 2) {
      out[i] = (cam.sx(r[i], r[i + 1]) - g.x0) * g.ppm;
      out[i + 1] = (cam.sy(r[i], r[i + 1], 0) - g.y0) * g.ppm;
    }
    return out;
  });
  scan(P, g.W, g.H, (y, xa, xb) => mask.fill(1, y * g.W + xa, y * g.W + xb + 1));
}
/** A box of pixels, ends exclusive. */
type Box = { x0: number; y0: number; x1: number; y1: number };

/** Board mm the pour keeps clear of other copper as drawn: the real clearance, opened out where it would close up on paper. */
export function pourClearance(cam: Camera, clearance: number): number {
  return Math.max(clearance, cam.gap(EDGE_MM) / cam.s);
}

/** A picture's tone at a sheet position, read smoothly between its cells; -1 where it has none. */
function toneAt(t: Target, sx: number, sy: number): number {
  const u = (sx - t.x0) / t.cell - 0.5, w = (sy - t.y0) / t.cell - 0.5;
  const i = Math.floor(u), j = Math.floor(w);
  if (i < 0 || j < 0 || i >= t.W - 1 || j >= t.H - 1) return -1;
  const a = u - i, b = w - j, k = j * t.W + i;
  if (!(t.weight[k] > 0 && t.weight[k + 1] > 0 && t.weight[k + t.W] > 0 && t.weight[k + t.W + 1] > 0)) return -1;
  return (t.tone[k] * (1 - a) + t.tone[k + 1] * a) * (1 - b) + (t.tone[k + t.W] * (1 - a) + t.tone[k + t.W + 1] * a) * b;
}

/**
 * The pour's planes over the sheet. `inner` marks the board in from its edge (a paper mask);
 * `keep` holds the rings round the other copper the pour stays out of, each filled on its own;
 * `spacing` is the hatch spacing on paper and `gap` the board mm between two planes; `style`
 * shapes them. `picture`, when given, moves the bands' edges onto its own within each plan cell;
 * `on`, when given, says whether the pour is switched on at a board position.
 */
export function pourPlanes(paper: Paper, plan: Board['plan'], inner: Uint8Array, keep: number[][], spacing: number, gap: number, style: PourStyle, picture?: Target, on?: (x: number, y: number) => boolean): Planes {
  const { cam } = paper;
  const ppm = Math.min(paper.ppm, 1 / (PIXEL * cam.nib));
  const W = Math.ceil((paper.x1 - paper.x0) * ppm), H = Math.ceil((paper.y1 - paper.y0) * ppm);
  const planes: Planes = { W, H, ppm, x0: paper.x0, y0: paper.y0, level: new Uint8Array(W * H) };
  const { level } = planes;
  const { zones, cuts } = zoneRings(paper, plan, inner, spacing, gap, style, picture, on);
  if (!zones.some((z) => z.length)) return planes;
  // Each band's zone over the board, the darker over the lighter.
  const work = new Uint8Array(W * H);
  zones.forEach((rings, b) => {
    if (!rings.length) return;
    work.fill(0);
    fillRings(planes, cam, work, rings);
    for (let i = 0; i < level.length; i++) if (work[i]) level[i] = b + 1;
  });
  // The copper: on the board and clear of everything else.
  work.fill(0);
  for (const r of keep) fillRings(planes, cam, work, [r]);
  for (let y = 0; y < H; y++) {
    const sy = planes.y0 + (y + 0.5) / ppm;
    for (let x = 0, i = y * W; x < W; x++, i++) if (level[i] && (work[i] || !paper.on(inner, planes.x0 + (x + 0.5) / ppm, sy))) level[i] = 0;
  }
  // Each band a plane of its own, with a gap on the lighter side wherever it meets a darker one.
  for (const k of [3, 2]) {
    if (!zones[k - 1].length) continue;
    work.fill(0);
    for (const r of zones[k - 1]) for (const piece of strokeRings([...r, r[0], r[1]], gap)) fillRings(planes, cam, work, [piece]);
    for (let i = 0; i < level.length; i++) if (work[i] && level[i] < k) level[i] = 0;
  }
  // Oversized planes split where the zones were cut, the gap kept exactly here: the zones'
  // straightened edges may have narrowed it.
  cuts.forEach((segs, b) => {
    if (!segs.length) return;
    work.fill(0);
    for (const s of segs) for (const piece of strokeRings(s, gap / 2)) fillRings(planes, cam, work, [piece]);
    for (let i = 0; i < level.length; i++) if (work[i] && level[i] === b + 1) level[i] = 0;
  });
  const box = boxOf(level, W, H, Math.ceil(NECK * spacing * ppm) + 2);
  if (!box) return planes;
  // No neck too thin to hold copper, and no island too small to read. Islands are what the copper
  // cuts off a plane, so they keep down to about a quarter of the smallest plane.
  open(level, W, box, (NECK / 2) * spacing * ppm);
  dropIslands(level, W, box, Math.max(ISLAND * (spacing * ppm) ** 2, SCRAP * style.least * ppm * ppm));
  return planes;
}

/**
 * Each band's zone as board rings, shaped on a coarse grid: the bands of the field and the
 * picture's detail, opened out to broad shapes with small ones dropped, traced, and drawn as
 * a designer draws a zone (see `zoneRing`). Holes come as rings of their own: fill them even-odd.
 * Each band's planes larger than the style allows are cut apart; the cuts come back as board
 * polylines by band, for the planes to keep a gap of `gap` board mm along them.
 */
function zoneRings(paper: Paper, plan: Board['plan'], inner: Uint8Array, spacing: number, gap: number, style: PourStyle, picture?: Target, on?: (x: number, y: number) => boolean): { zones: number[][][]; cuts: number[][][] } {
  const { cam } = paper;
  const ppm = Math.min(paper.ppm, ZONE_PIXELS / spacing);
  const g: Grid = { W: Math.ceil((paper.x1 - paper.x0) * ppm), H: Math.ceil((paper.y1 - paper.y0) * ppm), ppm, x0: paper.x0, y0: paper.y0 };
  const raw = new Uint8Array(g.W * g.H);
  const soft = picture && softened(picture, spacing);
  const k1 = cam.s * cam.sa;
  for (let py = 0; py < g.H; py++) {
    const sy = g.y0 + (py + 0.5) / ppm;
    const yr = -(sy - cam.cy) / k1;
    for (let px = 0; px < g.W; px++) {
      const sx = g.x0 + (px + 0.5) / ppm;
      if (!paper.on(inner, sx, sy)) continue;
      const xr = (sx - cam.cx) / cam.s;
      const x = xr * cam.cb + yr * cam.sb, y = -xr * cam.sb + yr * cam.cb;
      if (cellAt(plan, x, y) < 0) continue;
      const u = (x - plan.x0) / plan.cell - 0.5, w = (y - plan.y0) / plan.cell - 0.5;
      const i = Math.max(0, Math.min(plan.W - 2, Math.floor(u))), j = Math.max(0, Math.min(plan.H - 2, Math.floor(w)));
      const a = Math.max(0, Math.min(1, u - i)), b = Math.max(0, Math.min(1, w - j));
      const i1 = Math.min(plan.W - 1, i + 1), j1 = Math.min(plan.H - 1, j + 1);
      const k00 = j * plan.W + i, k10 = j * plan.W + i1, k01 = j1 * plan.W + i, k11 = j1 * plan.W + i1;
      const w00 = (1 - a) * (1 - b), w10 = a * (1 - b), w01 = (1 - a) * b, w11 = a * b;
      let f = plan.pour[k00] * w00 + plan.pour[k10] * w10 + plan.pour[k01] * w01 + plan.pour[k11] * w11;
      const t = soft ? toneAt(soft, sx, sy) : -1;
      if (t >= 0) {
        f *= Math.min(DETAIL, (1 - t) / Math.max(0.05, 1 - (plan.tone[k00] * w00 + plan.tone[k10] * w10 + plan.tone[k01] * w01 + plan.tone[k11] * w11)));
        f *= Math.max(0, Math.min(1, (PALE[1] - t) / (PALE[1] - PALE[0])));
      }
      if (f < BANDS[0] || (on && !on(x, y))) continue;
      raw[py * g.W + px] = f >= BANDS[2] ? 3 : f >= BANDS[1] ? 2 : 1;
    }
  }
  const pitch = spacing * ppm;
  const form = Math.max(0, Math.min(1, style.form));
  // Angular forms are broader and straighter, organic ones keep closer to the picture.
  const broad = BROAD * (0.75 + 0.5 * form);
  const box = boxOf(raw, g.W, g.H, Math.ceil(broad * pitch) + 2);
  if (!box) return { zones: [[], [], []], cuts: [[], [], []] };
  const work = new Uint8Array(raw.length);
  const tol = (STRAY * 2 ** ((form - 0.5) * 1.6) * spacing) / cam.s;
  // Each band's own part too thin to read as a plane of its own, such as the rim a soft edge
  // leaves round a darker zone, falls to the band below, the darkest first, so the edge steps
  // cleanly from one plane to the next.
  for (const k of [3, 2, 1]) {
    for (let i = 0; i < raw.length; i++) work[i] = raw[i] === k ? 1 : 0;
    open(work, g.W, box, (broad / 2) * pitch);
    for (let i = 0; i < raw.length; i++) if (raw[i] === k && !work[i]) raw[i] = k - 1;
  }
  // Planes larger than the style allows, cut apart, the darkest first, as each cut falls to the band below.
  const cuts: number[][][] = [[], [], []];
  if (Number.isFinite(style.most)) for (const k of [3, 2, 1]) cuts[k - 1] = splitPlanes(g, cam, raw, box, k, style.most * ppm * ppm, gap);
  const zones = [1, 2, 3].map((k) => {
    for (let i = 0; i < raw.length; i++) work[i] = raw[i] >= k ? 1 : 0;
    dropIslands(work, g.W, box, style.least * ppm * ppm);
    return traceOutlines(g, work).map((l) => zoneRing(cam, l, tol, form, style.round / cam.s)).filter((r) => r.length >= 6);
  });
  return { zones, cuts };
}

/**
 * Cut each 4-connected plane of band `k` larger than `most` pixels in two, again and again until
 * none is: straight across its middle, square to its length, along the nearest of the board's
 * eight directions, as a designer splits a plane. The cut falls to the band below, `gap` board
 * mm and a pixel wide so the pieces stay apart. Returns each cut as a board polyline.
 */
function splitPlanes(g: Grid, cam: Camera, raw: Uint8Array, box: Box, k: number, most: number, gap: number): number[][] {
  const { W, ppm } = g;
  // The board position of a pixel's centre is affine in the pixel: b = o + px·ex + py·ey.
  const [ox, oy] = cam.ground(g.x0 + 0.5 / ppm, g.y0 + 0.5 / ppm);
  const [ax, ay] = cam.ground(g.x0 + 1.5 / ppm, g.y0 + 0.5 / ppm);
  const [bx, by] = cam.ground(g.x0 + 0.5 / ppm, g.y0 + 1.5 / ppm);
  const exx = ax - ox, exy = ay - oy, eyx = bx - ox, eyy = by - oy;
  // A pixel's longest reach on the board, so the cut is at least a pixel wide whichever way it runs.
  const px = Math.max(Math.hypot(exx, exy), Math.hypot(eyx, eyy));
  const half = gap / 2 + 0.75 * px;
  const out: number[][] = [];
  const seen = new Uint8Array(raw.length);
  const queue = new Int32Array((box.x1 - box.x0) * (box.y1 - box.y0));
  // Each round halves every plane still too large; sixteen rounds take one down to a 65 536th.
  for (let round = 0, cut = 0; round < 16 && cut < CUTS; round++) {
    seen.fill(0);
    let any = false;
    for (let y = box.y0; y < box.y1; y++)
      for (let x = box.x0; x < box.x1; x++) {
        const s = y * W + x;
        if (raw[s] !== k || seen[s]) continue;
        // The plane, its middle and its spread on the board.
        let tail = 0, sx = 0, sy = 0;
        queue[tail++] = s;
        seen[s] = 1;
        for (let h = 0; h < tail; h++) {
          const i = queue[h], ix = i % W, iy = (i - ix) / W;
          sx += ix;
          sy += iy;
          if (ix > box.x0 && !seen[i - 1] && raw[i - 1] === k) { seen[i - 1] = 1; queue[tail++] = i - 1; }
          if (ix < box.x1 - 1 && !seen[i + 1] && raw[i + 1] === k) { seen[i + 1] = 1; queue[tail++] = i + 1; }
          if (iy > box.y0 && !seen[i - W] && raw[i - W] === k) { seen[i - W] = 1; queue[tail++] = i - W; }
          if (iy < box.y1 - 1 && !seen[i + W] && raw[i + W] === k) { seen[i + W] = 1; queue[tail++] = i + W; }
        }
        if (tail <= most || cut >= CUTS) continue;
        const mx = sx / tail, my = sy / tail;
        let cxx = 0, cxy = 0, cyy = 0;
        for (let h = 0; h < tail; h++) {
          const i = queue[h], ix = i % W, dx = ix - mx, dy = (i - ix) / W - my;
          const u = dx * exx + dy * eyx, v = dx * exy + dy * eyy;
          cxx += u * u;
          cxy += u * v;
          cyy += v * v;
        }
        // Square to the plane's length, set on the nearest of the eight directions.
        const along = 0.5 * Math.atan2(2 * cxy, cxx - cyy) + Math.PI / 2;
        const a = Math.round(along / (Math.PI / 4)) * (Math.PI / 4);
        const ux = Math.cos(a), uy = Math.sin(a);
        const cx = ox + mx * exx + my * eyx, cy = oy + mx * exy + my * eyy;
        // Clear the pixels near the line, noting how far along it each lies.
        const ts: number[] = [];
        for (let h = 0; h < tail; h++) {
          const i = queue[h], ix = i % W, iy = (i - ix) / W;
          const dx = ox + ix * exx + iy * eyx - cx, dy = oy + ix * exy + iy * eyy - cy;
          if (Math.abs(dx * uy - dy * ux) >= half) continue;
          raw[i] = k - 1;
          ts.push(dx * ux + dy * uy);
        }
        if (!ts.length) continue;
        any = true;
        cut++;
        // One stretch of cut for each run across the plane, past its edges by the gap.
        ts.sort((p, q) => p - q);
        let from = ts[0];
        for (let j = 1; j <= ts.length; j++) {
          if (j < ts.length && ts[j] - ts[j - 1] <= 2 * px) continue;
          const t0 = from - gap, t1 = ts[j - 1] + gap;
          out.push([cx + ux * t0, cy + uy * t0, cx + ux * t1, cy + uy * t1]);
          if (j < ts.length) from = ts[j];
        }
      }
    if (!any) break;
  }
  return out;
}

/** Softened pictures, kept while their picture is, as tuning draws the same board again and again. */
const SOFTENED = new WeakMap<Target, { spacing: number; t: Target }>();

/** A picture with its tone blurred to about a hatch spacing and a half, so the zones follow its forms and not its grain. */
function softened(t: Target, spacing: number): Target {
  const had = SOFTENED.get(t);
  if (had && had.spacing === spacing) return had.t;
  const tone = Float32Array.from(t.tone);
  blur(tone, t.W, t.H, (SOFT * spacing) / t.cell);
  const out = { ...t, tone };
  SOFTENED.set(t, { spacing, t: out });
  return out;
}

/**
 * A traced outline (sheet mm) as a zone's ring on the board: simplified to straight edges within
 * `tol` board mm, and each edge within a few degrees of one of the traces' eight directions set
 * on it, as a designer draws a zone. How few degrees goes with `form`: in the middle, steeper
 * edges keep their slant, so a picture's diagonals don't turn into stairs; towards organic
 * (0) the outline keeps its own angles and its corners are cut into curves; towards angular (1)
 * every edge is set on one of the eight, a slanted one in two steps. Corners are then rounded
 * to `round` board mm where that's more than nothing.
 */
function zoneRing(cam: Camera, line: number[], tol: number, form: number, round: number): number[] {
  const b: number[] = [];
  for (let i = 0; i < line.length - 2; i += 2) b.push(...cam.ground(line[i], line[i + 1]));
  const p = simplify(b, tol);
  p.length -= 2;
  const n = p.length / 2;
  if (n < 3) return [];
  const snap = SNAP * form;
  // Each edge as a line: its middle and its direction, set on the nearest of the eight where close.
  const lx: number[] = [], ly: number[] = [], ux: number[] = [], uy: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
    let a = Math.atan2(by - ay, bx - ax);
    const k = Math.round(a / (Math.PI / 4));
    if (Math.abs(a - k * (Math.PI / 4)) < snap) a = k * (Math.PI / 4);
    lx.push((ax + bx) / 2);
    ly.push((ay + by) / 2);
    ux.push(Math.cos(a));
    uy.push(Math.sin(a));
  }
  // Corners where neighbouring edges meet; where they run nearly together, or would meet far
  // off, the corner as traced.
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const h = (i + n - 1) % n;
    const cross = ux[h] * uy[i] - uy[h] * ux[i];
    const px = p[i * 2], py = p[i * 2 + 1];
    if (Math.abs(cross) < 0.3) {
      out.push(px, py);
      continue;
    }
    const t = ((lx[i] - lx[h]) * uy[i] - (ly[i] - ly[h]) * ux[i]) / cross;
    const cx = lx[h] + ux[h] * t, cy = ly[h] + uy[h] * t;
    if (Math.hypot(cx - px, cy - py) > 3 * tol) out.push(px, py);
    else out.push(cx, cy);
  }
  let ring = out;
  // Past the middle, slanted edges step along the eight directions, more of them the more angular.
  if (form > 0.5) ring = octilinear(ring, (1 - form) * (Math.PI / 4));
  // Short of it, corners are cut towards curves: by a quarter of each edge from a quarter of the way.
  const cut = Math.min(0.25, 0.5 - form);
  if (cut > 0) ring = chaikin(chaikin(ring, cut), cut);
  if (round > 0) ring = fillet(ring, round);
  return ring;
}

/** A closed ring with each edge more than `slack` radians off the eight directions replaced by two along the nearest of them, the bend on alternate sides. */
function octilinear(p: number[], slack: number): number[] {
  const n = p.length / 2, step = Math.PI / 4, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2], ay = p[i * 2 + 1], dx = p[j * 2] - ax, dy = p[j * 2 + 1] - ay;
    out.push(ax, ay);
    const a = Math.atan2(dy, dx);
    if (Math.abs(a - Math.round(a / step) * step) <= slack + 1e-9 || Math.hypot(dx, dy) < 1e-9) continue;
    // The edge as so much along each of the two directions either side of it.
    const lo = Math.floor(a / step) * step, hi = lo + step;
    const lx = Math.cos(lo), ly = Math.sin(lo), hx = Math.cos(hi), hy = Math.sin(hi);
    const det = lx * hy - ly * hx;
    const s = (dx * hy - dy * hx) / det, t = (lx * dy - ly * dx) / det;
    if (i % 2) out.push(ax + lx * s, ay + ly * s);
    else out.push(ax + hx * t, ay + hy * t);
  }
  return out;
}

/** Chaikin's corner cutting on a closed ring: each edge keeps its middle, from `q` to `1 - q` of the way along. */
function chaikin(p: number[], q: number): number[] {
  const n = p.length / 2, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
    out.push(ax + (bx - ax) * q, ay + (by - ay) * q, ax + (bx - ax) * (1 - q), ay + (by - ay) * (1 - q));
  }
  return out;
}

/** A closed ring without the points where it runs straight on, or doubles on itself, which aren't corners. */
function corners(q: number[]): number[] {
  const n = q.length / 2, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const h = (i + n - 1) % n, j = (i + 1) % n;
    const ax = q[i * 2] - q[h * 2], ay = q[i * 2 + 1] - q[h * 2 + 1], bx = q[j * 2] - q[i * 2], by = q[j * 2 + 1] - q[i * 2 + 1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-9 || lb < 1e-9 || (Math.abs(ax * by - ay * bx) < 1e-3 * la * lb && ax * bx + ay * by > 0)) continue;
    out.push(q[i * 2], q[i * 2 + 1]);
  }
  return out.length >= 6 ? out : q;
}

/** A closed ring with every corner rounded on an arc of radius `r`, smaller where its edges are too short to take it. */
function fillet(q: number[], r: number): number[] {
  const p = corners(q);
  const n = p.length / 2, out: number[] = [];
  // Each edge's length, so a corner takes at most half of either edge.
  const len: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    len.push(Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]));
  }
  for (let i = 0; i < n; i++) {
    const h = (i + n - 1) % n, j = (i + 1) % n;
    const px = p[i * 2], py = p[i * 2 + 1];
    if (len[h] < 1e-9 || len[i] < 1e-9) { out.push(px, py); continue; }
    const ax = (p[h * 2] - px) / len[h], ay = (p[h * 2 + 1] - py) / len[h];
    const bx = (p[j * 2] - px) / len[i], by = (p[j * 2 + 1] - py) / len[i];
    // The angle between the two edges at the corner; nearly straight on, nothing to round.
    const angle = Math.acos(Math.max(-1, Math.min(1, ax * bx + ay * by)));
    if (angle > Math.PI - 0.02) { out.push(px, py); continue; }
    const tan = Math.tan(angle / 2);
    const t = Math.min(r / tan, len[h] / 2, len[i] / 2), rr = t * tan;
    // The arc's centre on the bisector, and its ends where it meets each edge.
    const mx = ax + bx, my = ay + by, ml = Math.hypot(mx, my);
    const d = rr / Math.sin(angle / 2);
    const cx = px + (mx / ml) * d, cy = py + (my / ml) * d;
    const a0 = Math.atan2(py + ay * t - cy, px + ax * t - cx);
    let sweep = Math.atan2(py + by * t - cy, px + bx * t - cx) - a0;
    if (sweep > Math.PI) sweep -= 2 * Math.PI;
    if (sweep < -Math.PI) sweep += 2 * Math.PI;
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 16)));
    for (let s = 0; s <= steps; s++) {
      const a = a0 + (sweep * s) / steps;
      out.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
  }
  return out;
}

/** The box round a mask's set pixels, grown by `m` and kept on the grid; null if none is set. */
function boxOf(mask: Uint8Array, W: number, H: number, m: number): Box | null {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let first = -1, last = -1;
    for (let x = 0; x < W; x++) if (mask[row + x]) { if (first < 0) first = x; last = x; }
    if (first < 0) continue;
    if (y < y0) y0 = y;
    y1 = y;
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
  }
  if (x1 < 0) return null;
  return { x0: Math.max(0, x0 - m), y0: Math.max(0, y0 - m), x1: Math.min(W, x1 + 1 + m), y1: Math.min(H, y1 + 1 + m) };
}

/** Opening: clear whatever a disc of radius `r` pixels, kept inside the mask, can't reach. */
function open(mask: Uint8Array, W: number, box: Box, r: number): void {
  const dist = new Float32Array(mask.length);
  distanceTo(dist, W, box, mask, 0);
  const core = new Uint8Array(mask.length);
  for (let y = box.y0; y < box.y1; y++) for (let i = y * W + box.x0, end = y * W + box.x1; i < end; i++) core[i] = dist[i] >= r ? 1 : 0;
  distanceTo(dist, W, box, core, 1);
  for (let y = box.y0; y < box.y1; y++) for (let i = y * W + box.x0, end = y * W + box.x1; i < end; i++) if (dist[i] > r) mask[i] = 0;
}

/** Chamfer distance, in pixels, from every pixel in a box to the nearest whose mask is set (`set` 1) or clear (`set` 0); far where there is none. */
function distanceTo(d: Float32Array, W: number, box: Box, mask: Uint8Array, set: 0 | 1): void {
  const { x0, y0, x1, y1 } = box;
  const D = Math.SQRT2, FAR = 1e9;
  for (let y = y0; y < y1; y++)
    for (let x = x0, i = y * W + x0; x < x1; x++, i++) {
      if ((mask[i] !== 0 ? 1 : 0) === set) { d[i] = 0; continue; }
      let v = x > x0 ? d[i - 1] + 1 : FAR;
      if (y > y0) {
        const up = d[i - W] + 1;
        if (up < v) v = up;
        if (x > x0 && d[i - W - 1] + D < v) v = d[i - W - 1] + D;
        if (x < x1 - 1 && d[i - W + 1] + D < v) v = d[i - W + 1] + D;
      }
      d[i] = v;
    }
  for (let y = y1 - 1; y >= y0; y--)
    for (let x = x1 - 1, i = y * W + x1 - 1; x >= x0; x--, i--) {
      let v = d[i];
      if (v === 0) continue;
      if (x < x1 - 1 && d[i + 1] + 1 < v) v = d[i + 1] + 1;
      if (y < y1 - 1) {
        if (d[i + W] + 1 < v) v = d[i + W] + 1;
        if (x < x1 - 1 && d[i + W + 1] + D < v) v = d[i + W + 1] + D;
        if (x > x0 && d[i + W - 1] + D < v) v = d[i + W - 1] + D;
      }
      d[i] = v;
    }
}

/** Clear every 4-connected piece of one value smaller than `least` pixels. */
function dropIslands(mask: Uint8Array, W: number, box: Box, least: number): void {
  const seen = new Uint8Array(mask.length);
  const queue = new Int32Array((box.x1 - box.x0) * (box.y1 - box.y0));
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      const s = y * W + x;
      const v = mask[s];
      if (!v || seen[s]) continue;
      let tail = 0;
      queue[tail++] = s;
      seen[s] = 1;
      for (let h = 0; h < tail; h++) {
        const i = queue[h], ix = i % W, iy = (i - ix) / W;
        if (ix > box.x0 && !seen[i - 1] && mask[i - 1] === v) { seen[i - 1] = 1; queue[tail++] = i - 1; }
        if (ix < box.x1 - 1 && !seen[i + 1] && mask[i + 1] === v) { seen[i + 1] = 1; queue[tail++] = i + 1; }
        if (iy > box.y0 && !seen[i - W] && mask[i - W] === v) { seen[i - W] = 1; queue[tail++] = i - W; }
        if (iy < box.y1 - 1 && !seen[i + W] && mask[i + W] === v) { seen[i + W] = 1; queue[tail++] = i + W; }
      }
      if (tail < least) for (let k = 0; k < tail; k++) mask[queue[k]] = 0;
    }
}

/**
 * Marching squares, oriented: for each case of a cell's four corners (top left 8, top right 4,
 * bottom right 2, bottom left 1), the edges each piece of outline runs between (top 0, right 1,
 * bottom 2, left 3), with the set pixels on its right on the sheet. The saddles keep their two
 * corners apart, as the islands are counted.
 */
const CASES: [number, number][][] = (() => {
  const pairs: [number, number][][] = [[], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[0, 1], [3, 2]], [[0, 2]], [[0, 3]], [[0, 3]], [[0, 2]], [[0, 3], [2, 1]], [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], []];
  // Corners as (x, y) in the cell with their bit, each edge's midpoint, and each edge's two corners.
  const corner = [[0, 0, 8], [1, 0, 4], [1, 1, 2], [0, 1, 1]];
  const mid = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
  const ends = [[0, 1], [1, 2], [3, 2], [0, 3]];
  return pairs.map((list, c) => list.map(([a, b]): [number, number] => {
    const [ix] = ends[a].filter((k) => c & corner[k][2]);
    const [cx, cy] = corner[ix];
    const dx = mid[b][0] - mid[a][0], dy = mid[b][1] - mid[a][1];
    return dx * (cy - mid[a][1]) - dy * (cx - mid[a][0]) > 0 ? [a, b] : [b, a];
  }));
})();

/**
 * The outlines of a grid's set pixels, as closed sheet-mm polylines (the first point repeated
 * last) with the set pixels on their right, simplified to within `tolerance` pixels.
 */
export function traceOutlines(g: Grid, mask: Uint8Array, tolerance = 0.6): number[][] {
  const { W, H, ppm } = g;
  const box = boxOf(mask, W, H, 1);
  if (!box) return [];
  // Edges by id: the top and left edges of the cell whose top-left pixel is (x, y), x and y from -1.
  const W2 = W + 2;
  const edgeId = (x: number, y: number, e: number) => {
    if (e === 1) return ((y + 1) * W2 + x + 2) * 2 + 1;
    if (e === 2) return ((y + 2) * W2 + x + 1) * 2;
    return ((y + 1) * W2 + x + 1) * 2 + (e === 3 ? 1 : 0);
  };
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] ? 1 : 0);
  const next = new Map<number, number>();
  for (let y = box.y0 - 1; y < box.y1; y++) {
    let left = at(box.x0 - 1, y) * 8 + at(box.x0 - 1, y + 1);
    for (let x = box.x0 - 1; x < box.x1; x++) {
      const right = at(x + 1, y) * 4 + at(x + 1, y + 1) * 2;
      const c = left | right;
      left = (right & 4) << 1 | (right & 2) >> 1;
      if (c === 0 || c === 15) continue;
      for (const [a, b] of CASES[c]) next.set(edgeId(x, y, a), edgeId(x, y, b));
    }
  }
  const out: number[][] = [];
  const point = (id: number, pts: number[]) => {
    const v = id & 1, cell = id >> 1, cx = (cell % W2) - 1, cy = Math.floor(cell / W2) - 1;
    // A top edge's midpoint lies half a pixel right of its pixel's centre; a left edge's, half a pixel down.
    pts.push(g.x0 + (cx + (v ? 0.5 : 1)) / ppm, g.y0 + (cy + (v ? 1 : 0.5)) / ppm);
  };
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const pts: number[] = [];
    let id = start;
    while (next.has(id)) {
      point(id, pts);
      const to = next.get(id)!;
      next.delete(id);
      id = to;
    }
    if (pts.length >= 6) out.push(simplify(pts, tolerance / ppm));
  }
  return out;
}

/** Douglas–Peucker on a closed ring of flat x, y points; the result repeats its first point last. */
function simplify(ring: number[], tol: number): number[] {
  const n = ring.length / 2;
  // Split the ring at its first point and the point farthest from it.
  let far = 0, best = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(ring[i * 2] - ring[0], ring[i * 2 + 1] - ring[1]);
    if (d > best) { best = d; far = i; }
  }
  const keep = new Uint8Array(n + 1);
  keep[0] = keep[far] = keep[n] = 1;
  const at = (i: number) => (i % n) * 2;
  const stack = [0, far, far, n];
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    const ax = ring[at(a)], ay = ring[at(a) + 1], bx = ring[at(b)], by = ring[at(b) + 1];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1, wd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - ring[at(i) + 1]) - (ax - ring[at(i)]) * (by - ay)) / l;
      if (d > wd) { wd = d; worst = i; }
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push(a, worst, worst, b);
  }
  const out: number[] = [];
  for (let i = 0; i <= n; i++) if (keep[i]) out.push(ring[at(i)], ring[at(i) + 1]);
  return out;
}

/**
 * The pour's hatch angles on the sheet, degrees: lines along the board, not the paper, so they
 * lie on it and turn with it, and a second set square to them on the board for the darkest band.
 * They run 22.5° off the traces' eight directions, so no trace runs along them, and of those the
 * pair whose first set lies farthest from the shadows' hatching is taken.
 */
export function pourAngles(cam: Camera): [number, number] {
  const onSheet = (deg: number) => {
    const a = (deg * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
    const t = (Math.atan2(-cam.sa * (cam.sb * dx + cam.cb * dy), cam.cb * dx - cam.sb * dy) * 180) / Math.PI;
    return ((t % 180) + 180) % 180;
  };
  const off = (t: number) => {
    const d = Math.abs(t - SHADOW_ANGLE) % 180;
    return Math.min(d, 180 - d);
  };
  let best = 22.5;
  for (const deg of [67.5, 112.5, 157.5]) if (off(onSheet(deg)) > off(onSheet(best)) + 1e-9) best = deg;
  return [onSheet(best), onSheet(best + 90)];
}
