import type { Camera } from './camera';
import { letter, letterable, measure } from './lettering';
import { boardName, type Settings } from './settings';

/**
 * The margin of the sheet, set out like the title strip of an engineering drawing: a double
 * neat line round the drawing, and below it the board's name (unless the board carries it),
 * its size, the scale and the view, a scale bar in board millimetres and the imprint. All in
 * single strokes for the plotter.
 */

type Lines = number[][];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function rect(x0: number, y0: number, x1: number, y1: number): number[] {
  return [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];
}

/** Board lengths a scale bar can show, mm. */
const BAR_MM = [1, 2, 5, 10, 20, 25, 50, 100];

/** Board length of a scale bar that fits in maxWidth sheet mm, and how many parts it has. */
function barLength(cam: Camera, maxWidth: number): { m: number; parts: number } | null {
  const fit = BAR_MM.filter((m) => m * cam.s <= maxWidth);
  if (!fit.length) return null;
  const m = fit[fit.length - 1];
  const lead = String(m).replace(/0+$/, '');
  return { m, parts: lead === '5' || lead === '25' ? 5 : 4 };
}

/** The scale as a ratio: 3:1, 1.5:1, 1:2. */
export function scaleText(zoom: number): string {
  const r = (v: number) => String(Math.round(v * 100) / 100);
  return zoom >= 1 ? `${r(zoom)}:1` : `1:${r(1 / zoom)}`;
}

/** An alternating scale bar of board millimetres, true along the board's x axis, with the ratio above. */
function scaleBar(cam: Camera, set: Settings, x: number, cy: number, bar: { m: number; parts: number }, t: number): Lines {
  const out: Lines = [];
  const w = bar.m * cam.s;
  const bh = Math.max(1.1, t * 0.7);
  const top = cy - bh / 2;
  out.push(...letter(`SCALE ${scaleText(set.zoom)}`, x, top - t * 0.75, { h: t, track: 0.6 }));
  out.push(rect(x, top, x + w, top + bh));
  const seg = w / bar.parts;
  const pitch = Math.max(0.25, set.penWidth * 0.9);
  for (let i = 0; i < bar.parts; i++) {
    const sx = x + i * seg;
    if (i) out.push([sx, top, sx, top + bh]);
    if (i % 2) continue;
    let k = 0;
    for (let y = top + pitch; y < top + bh - pitch * 0.5; y += pitch) out.push(k++ % 2 ? [sx + seg, y, sx, y] : [sx, y, sx + seg, y]);
  }
  const below = top + bh + t * 0.75 + t;
  out.push(...letter('0', x, below, { h: t, align: 'center' }));
  out.push(...letter(`${bar.m} MM`, x + w, below, { h: t, align: 'center' }));
  return out;
}

/** Shrink a cap height so the line fits in maxWidth. */
function fit(text: string, h: number, maxWidth: number, track = 0, min = 0.9): number {
  const w = measure(text, h, track);
  return w > maxWidth ? Math.max(min, (h * maxWidth) / w) : h;
}

/** How far the frame's outer line stands off the drawing in a margin `m` mm wide. */
const frameGap = (m: number) => clamp(m * 0.1, 1.2, 2.5);

/** The frame round one drawing area: a line round it and, where the margin has room, a second line outside it. */
export function frame(area: readonly [number, number, number, number], m: number): Lines {
  const [x0, y0, x1, y1] = area;
  const out: Lines = [rect(x0, y0, x1, y1)];
  const g = frameGap(m);
  if (m >= 6) out.push(rect(x0 - g, y0 - g, x1 + g, y1 + g));
  return out;
}

/**
 * Where marginalia go on one sheet of a set: its drawing area and margin, the bottom edge of
 * the sheet, and which notes it carries below the drawing (the title and imprint, the scale
 * bar, both or none).
 */
export type MarginArea = { rect: readonly [number, number, number, number]; m: number; bottom: number; notes: 'all' | 'title' | 'scale' | 'none' };

/**
 * The notes below a drawing of a board `size` mm (length and width). `titled` says the board
 * already carries its name on the silkscreen, so the margin doesn't letter it again.
 */
export function marginalia(set: Settings, cam: Camera, size: [number, number], titled = false, now = new Date(), area: MarginArea = { rect: cam.rect, m: cam.rect[0], bottom: cam.sheet[1], notes: 'all' }): Lines {
  const out: Lines = [];
  const H = area.bottom;
  const [x0, , x1, y1] = area.rect;
  const m = area.m;
  const g = set.frame && m >= 6 ? frameGap(m) : 0;
  const t = clamp(m * 0.085, 1.3, 2);
  if (area.notes === 'none') return out;

  const top = y1 + (g ? g + 0.9 + t : 0) + clamp(m * 0.12, 1.5, 4);
  const bottom = H - clamp(m * 0.22, 2.5, 9);
  const room = bottom - top;
  if (room < 4.5) return out;
  const s = Math.max(clamp(room * 0.13, 1.2, 2.3), 4.8 * cam.nib);

  let right = x1;
  const bar = barLength(cam, Math.min(60, (x1 - x0) * 0.22));
  if (area.notes !== 'title' && bar && room >= 3 * s + 2) {
    const bw = bar.m * cam.s;
    const lw = measure(`${bar.m} MM`, s) / 2;
    const bx = right - bw - lw;
    out.push(...scaleBar(cam, set, bx, (top + bottom) / 2, bar, s));
    right = bx - lw - 8;
  }
  const width = right - x0;
  if (area.notes === 'scale' || width < 30) return out;
  let line1: number;
  if (titled || set.titleMode !== 'auto') {
    // Without a title, the two lines of notes stand level with the scale bar's middle.
    line1 = Math.max(top + s * 1.4, (top + bottom) / 2 - s * 0.45);
  } else {
    const name = boardName(set).toUpperCase();
    const title = letterable(name) ? name : 'BOARD';
    const T = fit(title, Math.min(9, (room - 4.1 * s) / 1.4), width, 1.4, 2);
    const base = top + T * 1.4;
    out.push(...letter(title, x0, base, { h: T, track: 1.4 }));
    line1 = base + s * 2.2;
  }
  const date = `${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  const by = set.imageCreator.trim();
  const what = `${Math.round(size[0])} × ${Math.round(size[1])} MM · 1.6 MM FR-4 · SEED ${set.seed} · TURNED ${Math.round(set.bearing)}° · TILT ${Math.round(set.tilt)}°`;
  const imprint = `DRAWN WITH FLOATING INPUT${by && letterable(by) ? ` BY ${by.toUpperCase()}` : ''} · ${date.toUpperCase()}`;
  const line2 = line1 + s * 1.9;
  out.push(...letter(what, x0, line1, { h: fit(what, s, width, 0.3), track: 0.3 }));
  out.push(...letter(imprint, x0, line2, { h: fit(imprint, s, width, 0.3), track: 0.3 }));
  return out;
}
