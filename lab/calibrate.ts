/**
 * Calibration: the tone each zone lays down at its emptiest and fullest, measured by drawing
 * boards that are all one zone and averaging the ink over their middle, seen from afar, with
 * the reference pens on white paper. Writes `src/materials.ts`'s table.
 */
import { Camera } from '@/camera';
import { ZONES } from '@/board';
import { readImage } from '@/image-read';
import { inked, oklab, coverage, lightnessAt } from '@/image-tone';
import { TARGET_CELL, DARKEST } from '@/image-read';
import { render } from '@/render';
import { layout } from '@/scene';
import { pourFor } from '@/zones';
import { REFERENCE_SETTINGS, LINEWORK, type Settings } from '@/settings';
import type { Picture } from '@/picture';

const grey: Picture = { id: 'calibration-grey', name: 'Grey', w: 8, h: 8, rgba: new Uint8ClampedArray(8 * 8 * 4).fill(128) };

/** The tone a board of one zone at one fill comes out at, 0 the darkest a board gets, 1 paper. */
export function measure(zone: number, fill: number, zoom: number, seed = 1, more: Partial<Settings> = {}): number {
  const set: Settings = { ...structuredClone(REFERENCE_SETTINGS), zoom, seed, image: grey.id, ...more };
  const cam = new Camera(set);
  const target = readImage(grey, set, cam.rect);
  const board = layout(cam, target, set, undefined, (plan) => {
    plan.zone.fill(zone);
    plan.fill.fill(fill);
    plan.weight.fill(1);
    // The pour a zone starts with at that fill, before any tuning.
    plan.pour.fill(pourFor(zone, fill));
  });
  const drawing = render({ set, cam, target, board });
  const g = { x0: target.x0, y0: target.y0, cell: TARGET_CELL, W: target.W, H: target.H };
  const rgb = inked(coverage(drawing.pens, g, set.penWidth), set);
  // The middle of the board on the sheet, clear of its edge and the parts along it.
  let r = 0, gg = 0, b = 0, n = 0;
  for (let j = 0; j < g.H; j++)
    for (let i = 0; i < g.W; i++) {
      const sx = g.x0 + (i + 0.5) * g.cell, sy = g.y0 + (j + 0.5) * g.cell;
      const [x, y] = cam.ground(sx, sy);
      if (Math.abs(x) > board.hw * 0.55 || Math.abs(y) > board.hh * 0.55) continue;
      const k = j * g.W + i;
      r += rgb[0][k]; gg += rgb[1][k]; b += rgb[2][k]; n++;
    }
  const lab = [0, 0, 0];
  oklab(r / n, gg / n, b / n, lab);
  const paper = lightnessAt('#ffffff', '#ffffff', 0);
  const dark = lightnessAt('#ffffff', set.pens[LINEWORK], DARKEST);
  return (lab[0] - dark) / (paper - dark);
}

export { ZONES };
