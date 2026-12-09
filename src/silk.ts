/**
 * The silkscreen: outlines round parts in the manner of real legends (two lines along a chip
 * resistor's sides, a box with a pin-one mark round a package, a plus by a capacitor's plus
 * side), reference designators set beside their parts where there's room, and the board's
 * name and revision in its largest stretch of bare board. Lines are cut back from copper when
 * drawn. See docs/board-rules.md.
 */
import { BARE, axes, type Part, type Plan, type Text } from './board';
import { to92Ring } from './footprints';
import { measure } from './lettering';
import { boardYear } from './markings';
import type { ArtKeep } from './art';

export type Silk = { silk: number[][]; text: Text[] };

type Box = [number, number, number, number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Packages whose box carries a pin-one dot. */
const PIN_ONE = new Set<Part['kind']>(['gull', 'qfn', 'bga', 'sot', 'dip', 'zif', 'header', 'sot223', 'sip', 'trimmer', 'dip-switch', 'seven-segment', 'radio-module', 'reflective-sensor']);

/** A closed circle of `n` segments, its last point on its first. */
function loop(cx: number, cy: number, r: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push(cx + Math.cos((i / n) * Math.PI * 2) * r, cy + Math.sin((i / n) * Math.PI * 2) * r);
  return out;
}

/**
 * Outlines, designators and lettering for the placed parts. `designators` can say, by where a
 * part stands, whether it gets one. Lettering keeps off ground `art` keeps.
 */
export function silkscreen(hw: number, hh: number, parts: Part[], plan: Plan, name: string, seed: number, zoom: number, designators: boolean | ((x: number, y: number) => boolean), art?: ArtKeep): Silk {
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
    const h = Math.max(0.7, Math.min(1.4, 2.2 / zoom));
    for (const p of parts) {
      if ((p.kind === 'tp' && h > 1) || (typeof designators === 'function' && !designators(p.x, p.y))) continue;
      const w = measure(p.ref, h, 0.3);
      const options: [number, number][] = [[p.x, p.y + p.cy + 0.35], [p.x, p.y - p.cy - 0.35 - h], [p.x + p.cx + 0.35 + w / 2, p.y - h / 2], [p.x - p.cx - 0.35 - w / 2, p.y - h / 2]];
      for (const [tx, ty] of options) {
        const box: Box = [tx - w / 2 - 0.1, ty - 0.1, tx + w / 2 + 0.1, ty + h + 0.1];
        if (box[0] < -hw + 0.5 || box[2] > hw - 0.5 || box[1] < -hh + 0.5 || box[3] > hh - 0.5) continue;
        if (taken.some((t) => overlaps(t, box)) || art?.hits(...box)) continue;
        taken.push(box);
        text.push({ text: p.ref, x: tx, y: ty, dx: 1, dy: 0, h, align: 'center' });
        break;
      }
    }
  }

  // The board's name in its biggest clear stretch of bare board, with a revision under it.
  const spot = largestBare(plan, taken, art);
  if (spot) {
    const [x0, y0, x1, y1] = spot;
    const title = name.toUpperCase();
    const rev = `REV ${String.fromCharCode(65 + (seed % 5))} · ${boardYear(seed)}`;
    const w = x1 - x0, hgt = y1 - y0;
    const h = Math.min(hgt * 0.38, (w * 0.85) / Math.max(1, measure(title, 1, 0.8)), 6);
    if (h >= 1.2) {
      const cx = (x0 + x1) / 2;
      const base = (y0 + y1) / 2 + h * 0.15;
      text.push({ text: title, x: cx, y: base, dx: 1, dy: 0, h, align: 'center', title: true });
      const small = Math.min(h * 0.45, (w * 0.8) / Math.max(1, measure(rev, 1, 0.3)));
      if (small >= 0.7) text.push({ text: rev, x: cx, y: base - small * 1.9, dx: 1, dy: 0, h: small, align: 'center' });
    }
  }
  return { silk, text };
}

function plus(out: number[][], x: number, y: number, r: number): void {
  out.push([x - r, y, x + r, y], [x, y - r, x, y + r]);
}

/** The largest rectangle of bare board cells clear of every part and the artwork, in board mm, or null. */
function largestBare(plan: Plan, taken: Box[], art?: ArtKeep): Box | null {
  const { W, H, cell, x0, y0 } = plan;
  const open = new Uint8Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (plan.zone[k] !== BARE || plan.weight[k] <= 0) continue;
      const b: Box = [x0 + i * cell, y0 + j * cell, x0 + (i + 1) * cell, y0 + (j + 1) * cell];
      if (!taken.some((t) => overlaps(t, b)) && !art?.hits(...b)) open[k] = 1;
    }
  // Largest rectangle in a histogram, row by row, preferring wide ones as lettering is.
  const heights = new Int32Array(W);
  let best: Box | null = null, bestScore = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) heights[i] = open[j * W + i] ? heights[i] + 1 : 0;
    const stack: number[] = [];
    for (let i = 0; i <= W; i++) {
      const hgt = i < W ? heights[i] : 0;
      while (stack.length && heights[stack[stack.length - 1]] >= hgt) {
        const top = stack.pop()!;
        const h = heights[top];
        const left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const w = i - left;
        // Lettering wants a strip about four times as wide as it is tall.
        const score = Math.min(w, h * 4) * Math.min(h, w / 4);
        if (h > 0 && score > bestScore) {
          bestScore = score;
          best = [x0 + left * cell, y0 + (j - h + 1) * cell, x0 + (left + w) * cell, y0 + (j + 1) * cell];
        }
      }
      stack.push(i);
    }
  }
  return best && (best[2] - best[0]) * (best[3] - best[1]) > 60 ? best : null;
}
