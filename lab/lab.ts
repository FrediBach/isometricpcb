/**
 * The lab's drawing: a picture made into a board and drawn as the worker does it, with its
 * likeness, counts, ink per feature and PNG views of the sheet and close-ups.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { planDrawing } from '@/panels';
import type { Picture } from '@/picture';
import { render } from '@/render';
import { boardScene, type Scene } from '@/scene';
import { DEFAULT_SETTINGS, type Settings } from '@/settings';
import { TARGET_CELL } from '@/image-read';
import { blur, coverage, inked, likeness, oklab } from '@/image-tone';
import { paint } from './png';

/** A picture from a PNG file. */
export function pictureFile(file: string, name: string): Picture {
  const { width: w, height: h, data } = PNG.sync.read(readFileSync(file));
  const id = createHash('sha256').update(`${w}x${h}:`).update(data).digest('hex').slice(0, 16);
  return { id, name, w, h, rgba: new Uint8ClampedArray(data) };
}

export type Result = { scene: Scene; svg: string; ms: number; likeness: number; ssim: number; counts: Record<string, number>; ink: Record<string, number>; sheet: Buffer; closeups: Buffer[]; plan: Buffer; squint: Buffer };

/** Draw a picture with some settings changed from the defaults. */
export function drawPicture(pic: Picture, more: Partial<Settings>, closeups: [number, number, number][] = []): Result {
  const set: Settings = { ...structuredClone(DEFAULT_SETTINGS), image: pic.id, imageName: pic.name, ...more };
  const t0 = performance.now();
  const scene = boardScene(pic, set);
  const tally = new Map<string, number[][]>();
  const drawing = render(scene, undefined, tally);
  const planned = planDrawing(drawing.pens, set, scene.cam.layout);
  const ms = performance.now() - t0;
  const t = scene.target;
  const cov = coverage(drawing.pens, { x0: t.x0, y0: t.y0, cell: TARGET_CELL, W: t.W, H: t.H }, set.penWidth, set.mono);
  const like = likeness(cov, t, set, t.paper - t.dark).likeness;
  const ink: Record<string, number> = {};
  for (const [name, lines] of tally) {
    let mm = 0;
    for (const l of lines) for (let i = 2; i < l.length; i += 2) mm += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
    ink[name] = Math.round(mm);
  }
  const [W, H] = scene.cam.sheet;
  const sheet = paint(drawing.pens, set.pens, set.penWidth, 4, [0, 0, W, H]);
  const close = closeups.map(([cx, cy, size]) => paint(drawing.pens, set.pens, set.penWidth, 14, [cx - size / 2, cy - size / 3, cx + size / 2, cy + size / 3]));
  return { scene, svg: planned.svg, ms, likeness: like.score, ssim: like.ssim, counts: { ...drawing.counts }, ink, sheet, closeups: close, plan: planPng(scene), squint: squintPng(scene, cov) };
}

/** Zone colours for the plan view, bare to power. */
const ZONE_RGB = [[250, 250, 250], [214, 150, 100], [240, 210, 120], [160, 210, 140], [110, 160, 220], [150, 90, 200], [200, 60, 60]];

/** The target's tone on the left and the board's plan over the sheet on the right, 2 px per mm. */
function planPng(scene: Scene): Buffer {
  const { cam, target: t, board } = scene;
  const [W0, H0] = cam.sheet;
  const ppm = 2, W = Math.round(W0 * ppm), H = Math.round(H0 * ppm);
  const png = new PNG({ width: W * 2, height: H });
  const p = board.plan;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = (x + 0.5) / ppm, sy = (y + 0.5) / ppm;
      const ci = Math.floor((sx - t.x0) / t.cell), cj = Math.floor((sy - t.y0) / t.cell);
      const tone = ci >= 0 && cj >= 0 && ci < t.W && cj < t.H ? t.tone[cj * t.W + ci] : 1;
      const g = Math.round(tone * 255);
      const a = (y * W * 2 + x) * 4;
      png.data.set([g, g, g, 255], a);
      const [bx, by] = cam.ground(sx, sy);
      const i = Math.floor((bx - p.x0) / p.cell), j = Math.floor((by - p.y0) / p.cell);
      const inside = Math.abs(bx) < board.hw && Math.abs(by) < board.hh && i >= 0 && j >= 0 && i < p.W && j < p.H;
      const c = inside ? ZONE_RGB[p.zone[j * p.W + i]] : [255, 255, 255];
      const f = inside ? 0.55 + 0.45 * p.fill[j * p.W + i] : 0;
      const b = (y * W * 2 + W + x) * 4;
      png.data.set([Math.round(255 - (255 - c[0]) * f), Math.round(255 - (255 - c[1]) * f), Math.round(255 - (255 - c[2]) * f), 255], b);
    }
  return PNG.sync.write(png);
}

/** The target's tone and the drawing's, both blurred as seen from across the room (σ 3 mm), side by side. */
function squintPng(scene: Scene, cov: Float32Array[]): Buffer {
  const t = scene.target;
  const rgb = inked(cov, scene.set);
  const drawn = new Float32Array(t.W * t.H), want = new Float32Array(t.W * t.H);
  const lab = [0, 0, 0];
  for (let i = 0; i < drawn.length; i++) {
    oklab(rgb[0][i], rgb[1][i], rgb[2][i], lab);
    drawn[i] = (lab[0] - t.dark) / (t.paper - t.dark);
    want[i] = t.weight[i] > 0 ? t.tone[i] : 1;
  }
  blur(drawn, t.W, t.H, 3 / t.cell);
  blur(want, t.W, t.H, 3 / t.cell);
  const png = new PNG({ width: t.W * 2, height: t.H });
  for (let y = 0; y < t.H; y++)
    for (let x = 0; x < t.W; x++) {
      const i = y * t.W + x;
      const a = Math.round(Math.max(0, Math.min(1, want[i])) * 255), b = Math.round(Math.max(0, Math.min(1, drawn[i])) * 255);
      png.data.set([a, a, a, 255], (y * t.W * 2 + x) * 4);
      png.data.set([b, b, b, 255], (y * t.W * 2 + t.W + x) * 4);
    }
  return PNG.sync.write(png);
}
