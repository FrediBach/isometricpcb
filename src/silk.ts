/**
 * The silkscreen: outlines round parts in the manner of real legends (two lines along a chip
 * resistor's sides, a box with a pin-one mark round a package, a plus by a capacitor's plus
 * side), reference designators set beside their parts where there's room, and the board's
 * name and revision in its largest stretch of bare board. Lines are cut back from copper when
 * drawn. See docs/board-rules.md.
 */
import { BARE, axes, boardOutline, type Board, type Part, type Text, type TitleArea } from './board';
import type { Camera } from './camera';
import { pointInRing } from './geo';
import { to92Ring } from './footprints';
import { letter, measure } from './lettering';
import { LOD, shows } from './lod';
import { boardYear } from './markings';
import { packageStyle } from './package-style';

/** Clearance between the silkscreen and the board edge, mm. */
export const SILK_EDGE = 0.4;

type SilkBoard = Pick<Board, 'hw' | 'hh' | 'r' | 'plan' | 'parts' | 'art'> & Partial<Pick<Board, 'traces'>>;

/** The part outlines and designators, and the ground available for the board's title. */
export type Silk = { silk: number[][]; text: Text[]; titleArea?: TitleArea };

type Box = [number, number, number, number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Packages whose box carries a pin-one dot. */
const PIN_ONE = new Set<Part['kind']>(['gull', 'qfn', 'bga', 'sot', 'dip', 'eprom', 'zif', 'header', 'sot223', 'sip', 'trimmer', 'dip-switch', 'seven-segment', 'radio-module', 'reflective-sensor', 'camera', 'flip-dot', 'ultrasonic', 'fan', 'transformer']);

/** A closed circle of `n` segments, its last point on its first. */
function loop(cx: number, cy: number, r: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push(cx + Math.cos((i / n) * Math.PI * 2) * r, cy + Math.sin((i / n) * Math.PI * 2) * r);
  return out;
}

/**
 * Outlines, designators and lettering for the placed parts. `designators` can say, by where a
 * part stands, whether it gets one. Lettering keeps clear of board art.
 */
export function silkscreen(board: SilkBoard, cam: Camera, name: string, seed: number, designators: boolean | ((x: number, y: number) => boolean)): Silk {
  const { hw, hh, parts } = board;
  const art = board.art?.keep;
  const silk: number[][] = [];
  const text: Text[] = [];
  const rect = (x0: number, y0: number, x1: number, y1: number) => silk.push([x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]);
  for (const p of parts) {
    const { x, y } = p;
    const hx = p.cx - 0.15, hy = p.cy - 0.15;
    const long = p.rot % 2 ? 'y' : 'x';
    switch (p.kind) {
      case 'chip':
      case 'crystal':
      case 'inductor':
      case 'tantalum':
        // Two lines along the long sides; the ends are pads.
        if (long === 'x') {
          silk.push([x - hx * 0.45, y - hy, x + hx * 0.45, y - hy], [x - hx * 0.45, y + hy, x + hx * 0.45, y + hy]);
        } else {
          silk.push([x - hx, y - hy * 0.45, x - hx, y + hy * 0.45], [x + hx, y - hy * 0.45, x + hx, y + hy * 0.45]);
        }
        if (p.kind === 'tantalum') {
          const [ux, uy] = axes(p.rot);
          plus(silk, x - ux * (hx + 0.6), y - uy * (hy + 0.6), 0.4);
        }
        break;
      case 'tp':
        break;
      case 'to92': {
        if (p.size[0] === 1) {
          // A metal can: a circle, with a tick for its tab.
          const [ux, uy, vx, vy] = axes(p.rot);
          const r = Math.min(hx, hy) - 0.4;
          silk.push(loop(x, y, r, 32), [x - (ux + vx) * r * 0.72, y - (uy + vy) * r * 0.72, x - (ux + vx) * (r + 0.5) * 0.72, y - (uy + vy) * (r + 0.5) * 0.72]);
          break;
        }
        const ring = to92Ring(p, hx, 24);
        silk.push([...ring, ring[0], ring[1]]);
        break;
      }
      case 'can': {
        // A box with its plus corners cut, and a plus beyond its plus end (the first pad, at −a).
        const [ux, uy] = axes(p.rot);
        const la = p.rot % 2 ? hy : hx;
        const c = Math.min(hx, hy) * 0.35;
        silk.push([x - hx + c, y - hy, x + hx - c, y - hy, x + hx, y - hy + c, x + hx, y + hy - c, x + hx - c, y + hy, x - hx + c, y + hy, x - hx, y + hy - c, x - hx, y - hy + c, x - hx + c, y - hy]);
        plus(silk, x - ux * (la + 0.9), y - uy * (la + 0.9), 0.5);
        break;
      }
      case 'radial':
      case 'loop-tp':
      case 'sounder':
      case 'photoresistor':
      case 'drum-inductor':
      case 'toroid':
      case 'filament-lamp':
      case 'pot-core':
      case 'pir':
      case 'magic-eye':
      case 'valve':
      case 'nixie':
      case 'dekatron':
      case 'coin': {
        // A circle, and for an electrolytic its minus half (the second pad, at +a) hatched.
        const r = Math.min(hx, hy);
        silk.push(loop(x, y, r, 32));
        if (p.kind === 'radial') {
          const [ux, uy] = axes(p.rot);
          for (let k = 1; k < 5; k++) {
            const d = (k / 5) * r;
            const half = Math.sqrt(Math.max(0, r * r - d * d)) * 0.95;
            silk.push([x + ux * d - uy * half, y + uy * d + ux * half, x + ux * d + uy * half, y + uy * d - ux * half]);
          }
        }
        break;
      }
      case 'led-th': {
        // A circle with a flat on the cathode side, at the part's +a end, as the flange has.
        const r = Math.min(hx, hy);
        const [ux, uy] = axes(p.rot);
        const ring: number[] = [];
        for (let i = 0; i <= 32; i++) {
          const t = (i / 32) * Math.PI * 2;
          const a = Math.min(Math.cos(t) * r, r * 0.8), b = Math.sin(t) * r;
          ring.push(x + ux * a - uy * b, y + uy * a + ux * b);
        }
        silk.push(ring);
        break;
      }
      case 'piezo': {
        // A circle round the disc, which stands back from the pads at +a.
        const [ux, uy] = axes(p.rot);
        silk.push(loop(x - ux * 1.2, y - uy * 1.2, 10.3, 40));
        break;
      }
      case 'speaker':
        // The round basket can also come with a square mounting flange.
        if (packageStyle(p.seed)) rect(x - hx, y - hy, x + hx, y + hy);
        else silk.push(loop(x, y, Math.min(hx, hy), 32));
        break;
      case 'cell': {
        // A box, and a plus inside it at the plus end (+a).
        rect(x - hx, y - hy, x + hx, y + hy);
        const [ux, uy] = axes(p.rot);
        const la = p.rot % 2 ? hy : hx;
        plus(silk, x + ux * (la - 5), y + uy * (la - 5), 0.9);
        break;
      }
      case 'diode': {
        rect(x - hx, y - hy, x + hx, y + hy);
        // The cathode band, at the part's +a end.
        const [ux, uy] = axes(p.rot);
        const bx = x + ux * hx * 0.7, by = y + uy * hy * 0.7;
        silk.push(ux ? [bx, y - hy, bx, y + hy] : [x - hx, by, x + hx, by]);
        break;
      }
      default: {
        rect(x - hx, y - hy, x + hx, y + hy);
        // Pin one: a dot outside the corner nearest the first pad.
        if (PIN_ONE.has(p.kind)) {
          const [ux, uy, vx, vy] = axes(p.rot);
          const la = p.rot % 2 ? hy : hx, lb = p.rot % 2 ? hx : hy;
          const cx = x - ux * (la + 0.6) - vx * (lb - 0.2), cy = y - uy * (la + 0.6) - vy * (lb - 0.2);
          silk.push(loop(cx, cy, 0.25, 10));
        }
      }
    }
  }

  // Designators where there's room beside their parts, never over a part or another designator.
  const taken: Box[] = parts.map((p) => [p.x - p.cx, p.y - p.cy, p.x + p.cx, p.y + p.cy]);
  if (designators) {
    const h = Math.max(0.7, Math.min(1.4, 2.2 / cam.s));
    // Copper along an image strip runs close past its bank's parts, where a designator would be cut through.
    const stripCopper = (board.traces ?? []).filter((t) => t.strip);
    const crossed = (box: Box) => stripCopper.some(({ pts, width }) => {
      for (let i = 2; i < pts.length; i += 2) {
        const dx = pts[i] - pts[i - 2], dy = pts[i + 1] - pts[i - 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.2));
        for (let j = 0; j <= n; j++) {
          const x = pts[i - 2] + (dx * j) / n, y = pts[i - 1] + (dy * j) / n;
          if (x > box[0] - width / 2 && x < box[2] + width / 2 && y > box[1] - width / 2 && y < box[3] + width / 2) return true;
        }
      }
      return false;
    });
    for (const p of parts) {
      if ((p.kind === 'tp' && h > 1) || (typeof designators === 'function' && !designators(p.x, p.y))) continue;
      const w = measure(p.ref, h, 0.3);
      const options: [number, number][] = [[p.x, p.y + p.cy + 0.35], [p.x, p.y - p.cy - 0.35 - h], [p.x + p.cx + 0.35 + w / 2, p.y - h / 2], [p.x - p.cx - 0.35 - w / 2, p.y - h / 2]];
      for (const [tx, ty] of options) {
        const box: Box = [tx - w / 2 - 0.1, ty - 0.1, tx + w / 2 + 0.1, ty + h + 0.1];
        if (box[0] < -hw + 0.5 || box[2] > hw - 0.5 || box[1] < -hh + 0.5 || box[3] > hh - 0.5) continue;
        if (taken.some((t) => overlaps(t, box)) || art?.hits(...box) || crossed(box)) continue;
        taken.push(box);
        text.push({ text: p.ref, x: tx, y: ty, dx: 1, dy: 0, h, align: 'center' });
        break;
      }
    }
  }

  const rev = `REV ${String.fromCharCode(65 + (seed % 5))} · ${boardYear(seed)}`;
  const titleArea = name ? { ...titleGround(board, cam, taken), title: name.toUpperCase(), rev } : undefined;
  return { silk, text, titleArea };
}

function plus(out: number[][], x: number, y: number, r: number): void {
  out.push([x - r, y, x + r, y], [x, y - r, x, y + r]);
}

/** Bounds of the actual strokes at unit cap height, including accents and descenders. */
function inkBounds(text: string): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const line of letter(text, 0, 0, { h: 1, align: 'center', track: 0.3 }))
    for (let i = 0; i < line.length; i += 2) {
      b[0] = Math.min(b[0], line[i]); b[2] = Math.max(b[2], line[i]);
      b[1] = Math.min(b[1], line[i + 1]); b[3] = Math.max(b[3], line[i + 1]);
    }
  return b;
}

/** Free half-cells of the plan inside the board edge and one printable panel. */
function titleGround(board: SilkBoard, cam: Camera, taken: Box[]) {
  const { plan } = board;
  // Half cells let the lettering use the clear side of a block crossed by a trace or a frame.
  const { x0, y0 } = plan, cell = plan.cell / 2, W = plan.W * 2, H = plan.H * 2;
  const open = new Uint8Array(W * H);
  const inset = SILK_EDGE + cam.nib / (2 * cam.s * cam.sa);
  const outlineAt = (d: number) => boardOutline(board.hw - d, board.hh - d, Math.max(0, board.r - d));
  const inner = outlineAt(inset);
  // Leave a visual margin inside both the physical board and the trimmed sheet when space allows.
  const margin = 0.07;
  const interior = outlineAt(inset + margin * 2 * Math.min(board.hw, board.hh));
  const sxHalf = (Math.abs(cam.cb) + Math.abs(cam.sb)) * cell * cam.s / 2;
  const syHalf = sxHalf * cam.sa;
  const rim = cam.nib / 2;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = (j >> 1) * plan.W + (i >> 1);
      if (plan.zone[k] !== BARE) continue;
      const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell;
      // The corner farthest from the centre decides for the whole cell on a rounded board.
      if (!pointInRing(Math.abs(x) + cell / 2, Math.abs(y) + cell / 2, inner)) continue;
      const sx = cam.sx(x, y), sy = cam.sy(x, y, 0);
      const panel = cam.panels.find(([l, t, r, b]) => sx - sxHalf >= l + rim && sx + sxHalf <= r - rim && sy - syHalf >= t + rim && sy + syHalf <= b - rim);
      if (!panel || board.art?.keep.hits(x - cell / 2, y - cell / 2, x + cell / 2, y + cell / 2)) continue;
      const [l, t, r, b] = panel;
      const gap = Math.min(sx - sxHalf - l, r - sx - sxHalf, sy - syHalf - t, b - sy - syHalf);
      open[j * W + i] = gap >= rim + margin * Math.min(r - l, b - t) && pointInRing(Math.abs(x) + cell / 2, Math.abs(y) + cell / 2, interior) ? 2 : 1;
    }

  for (const [l, b, r, t] of taken) {
    const first = Math.max(0, Math.floor((l - x0) / cell)), end = Math.min(W, Math.ceil((r - x0) / cell));
    if (first >= end) continue;
    for (let j = Math.max(0, Math.floor((b - y0) / cell)); j < Math.min(H, Math.ceil((t - y0) / cell)); j++)
      open.fill(0, j * W + first, j * W + end);
  }
  return { open, W, H, cell, x0, y0 };
}

type TitleFit = { cx: number; cy: number; h: number };
type ClearPatch = (left: number, top: number, right: number, bottom: number) => boolean;

/** The lettering and its footprint on the board, shared with the preview's drag handle. */
export type TitleBlock = TitleFit & { width: number; height: number; lines: Text[] };

/** Fit the two lines together in a clear patch wholly on the board and on one sheet. */
export function boardTitle(area: TitleArea, cam: Camera, clear: ClearPatch, manual?: TitleFit): TitleBlock | null {
  const { title, rev } = area;
  const t = inkBounds(title), r = inkBounds(rev);
  if (!Number.isFinite(t[0])) return null;
  const small = 0.45, gap = 0.4;
  const width = Math.max(t[2] - t[0], (r[2] - r[0]) * small);
  const height = t[3] - t[1] + gap + (r[3] - r[1]) * small;
  const fit = manual ?? autoTitleFit(area, cam, clear, width, height, small);
  if (!fit) return null;
  const { cx, cy, h } = fit;
  const dir = cam.cb < 0 ? -1 : 1;
  const withRev = h * small >= 0.7;
  const top = cy + dir * h * (withRev ? height : t[3] - t[1]) / 2;
  const line = (text: string, bounds: Box, size: number, inkTop: number): Text => ({
    text, h: size, dx: dir, dy: 0, align: 'center',
    x: cx - dir * size * (bounds[0] + bounds[2]) / 2, y: inkTop + dir * size * bounds[1],
  });
  const lines: Text[] = [{ ...line(title, t, h, top), title: true }];
  if (withRev) lines.push(line(rev, r, h * small, top - dir * h * (t[3] - t[1] + gap)));
  return { ...fit, width: width * h, height: (withRev ? height : t[3] - t[1]) * h, lines };
}

/** Check a manual footprint exactly where the user put it, including ground outside bare zones. */
export function titleFits(block: TitleBlock, board: Board, cam: Camera, clear: ClearPatch): boolean {
  const { cx, cy, width, height } = block;
  const box: Box = [cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2];
  const inset = SILK_EDGE + cam.nib / (2 * cam.s * cam.sa);
  const inner = boardOutline(board.hw - inset, board.hh - inset, Math.max(0, board.r - inset));
  const panel = cam.panelAtGround(cx, cy);
  if (panel < 0 || board.art?.keep.hits(...box)) return false;
  const [left, top, right, bottom] = cam.panels[panel];
  const rim = cam.nib / 2;
  for (const x of [box[0], box[2]]) for (const y of [box[1], box[3]]) {
    const sx = cam.sx(x, y), sy = cam.sy(x, y, 0);
    if (!pointInRing(x, y, inner) || sx < left + rim || sx > right - rim || sy < top + rim || sy > bottom - rim) return false;
  }
  if (board.parts.some(p => overlaps(box, [p.x - p.cx, p.y - p.cy, p.x + p.cx, p.y + p.cy]))) return false;
  for (const t of board.text) {
    const half = measure(t.text, t.h, 0.3) / 2;
    if (overlaps(box, [t.x - half, t.y, t.x + half, t.y + t.h])) return false;
  }
  // Test strips along the lettering so the empty corners of a rotated sheet box do not rule it out.
  const strips = Math.max(1, Math.ceil(width / height));
  for (let i = 0; i < strips; i++) {
    const x = box[0] + (i + 0.5) * width / strips;
    const sx = cam.sx(x, cy), sy = cam.sy(x, cy, 0);
    const dx = (Math.abs(cam.cb) * width / strips + Math.abs(cam.sb) * height) * cam.s / 2;
    const dy = (Math.abs(cam.sb) * width / strips + Math.abs(cam.cb) * height) * cam.s * cam.sa / 2;
    if (!clear(sx - dx, sy - dy, sx + dx, sy + dy)) return false;
  }
  return true;
}

function autoTitleFit(area: TitleArea, cam: Camera, clear: ClearPatch, width: number, height: number, small: number): TitleFit | null {
  const { open, W, H, cell, x0, y0 } = area;
  const sxHalf = (Math.abs(cam.cb) + Math.abs(cam.sb)) * cam.s * cell / 2;
  const syHalf = sxHalf * cam.sa;
  // Check the rendered copper and depth just once for the two fits.
  const visible = open.slice();
  for (let j = 0; j < H; j++) {
    const y = y0 + (j + 0.5) * cell;
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (!open[k]) continue;
      const x = x0 + (i + 0.5) * cell;
      const sx = cam.sx(x, y), sy = cam.sy(x, y, 0);
      if (!clear(sx - sxHalf, sy - syHalf, sx + sxHalf, sy + syHalf)) visible[k] = 0;
    }
  }

  const whole = titleFit(area, visible, 1, width, height, 6);
  if (whole.h < 1.2) return null;
  const interior = titleFit(area, visible, 2, width, height, whole.h);
  // Accept a smaller title farther in when both lines keep their detail at this zoom.
  const linesAt = (h: number) => {
    if (!shows(cam, LOD.designator, h)) return 0;
    return h * small >= 0.7 && shows(cam, LOD.designator, h * small) ? 2 : 1;
  };
  const useInset = interior.h >= Math.max(1.2, whole.h * 2 / 3) && linesAt(interior.h) === linesAt(whole.h);
  return useInset ? interior : whole;
}

/** The largest readable title in a rectangle of clear cells, with spare room on all four sides. */
function titleFit(area: TitleArea, visible: Uint8Array, level: number, width: number, height: number, maxH: number) {
  const { W, H, cell, x0, y0 } = area;
  // The inset already provides a margin, so the lettering can use more of that rectangle.
  const fill = level === 1 ? 0.8 : 0.95;
  const heights = new Int32Array(W);
  let best = { h: 0, cx: 0, cy: 0 }, bestGap = 0, bestArea = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) heights[i] = visible[j * W + i] >= level ? heights[i] + 1 : 0;
    const stack: number[] = [];
    for (let i = 0; i <= W; i++) {
      const next = i < W ? heights[i] : 0;
      while (stack.length && heights[stack[stack.length - 1]] >= next) {
        const rows = heights[stack.pop()!];
        if (!rows) continue;
        const left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const w = (i - left) * cell, d = rows * cell;
        const h = Math.min(maxH, fill * Math.min(w / width, d / height));
        const gap = Math.min(w - h * width, d - h * height);
        if (h < best.h || (h === best.h && gap < bestGap)) continue;
        const cx = x0 + (left + i) * cell / 2, cy = y0 + (j + 1 - rows / 2) * cell;
        if (h === best.h && gap === bestGap) {
          if (w * d < bestArea) continue;
          // Equal patches favour the one nearer the board centre, independent of scan order.
          if (w * d === bestArea && cx * cx + cy * cy >= best.cx * best.cx + best.cy * best.cy) continue;
        }
        best = { h, cx, cy };
        bestGap = gap;
        bestArea = w * d;
      }
      stack.push(i);
    }
  }
  return best;
}
