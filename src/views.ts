/**
 * Views: the same board drawn once per sheet, each sheet with its own centre and zoom, say the
 * whole board and two close-ups of one corner. The board is laid out once, on one sheet at the
 * Zoom setting; each view only draws it again with a camera of its own. See docs/coordinates.md#views.
 */
import { Camera, viewMap } from './camera';
import type { Target } from './image-read';
import { panelOrigin, sheetViews, viewZoom, type Layout } from './panels';
import { render, type Drawing, type OnStage } from './render';
import type { Scene } from './scene';
import type { SheetView } from './settings';

/** Whether a view is the drawing the board was laid out on: the whole board at the Zoom setting. */
const plain = (v: SheetView) => v.zoom === 1 && v.x === 0.5 && v.y === 0.5;

/** The camera for one view: closer by the view's zoom, its point of the 1× drawing in the middle. */
export function viewCamera(base: Camera, set: Scene['set'], v: SheetView): Camera {
  return new Camera({ ...set, zoom: set.zoom * viewZoom(v) }, viewMap(base, v).at);
}

/**
 * The target as a view sees it. Both cameras look the same way, so a view's sheet is the 1×
 * sheet scaled about a point: the same cells, on a grid moved and grown to match.
 */
export function viewTarget(base: Camera, cam: Camera, t: Target): Target {
  const k = cam.s / base.s;
  return { ...t, x0: cam.cx + k * (t.x0 - base.cx), y0: cam.cy + k * (t.y0 - base.cy), cell: t.cell * k };
}

/**
 * Draw every view and hang them in a row, as `layout` has them. Also returns the drawing at 1×,
 * which gives the title's place (every view letters it there) and is what likeness is scored on.
 */
export function renderViews(scene: Scene, l: Layout, onStage: OnStage, tally: Map<string, number[][]> | null): { base: Drawing; pens: number[][][] } {
  const { set, cam: base } = scene;
  const views = sheetViews(set).slice(0, l.cols);
  const reuse = views.findIndex(plain);
  const first = render(scene, onStage, reuse >= 0 ? tally : null);
  // Every view letters the title where the 1× drawing found room for it.
  const title = first.title;
  const placed: Scene['set'] = title && set.titleMode !== 'hidden'
    ? { ...set, titleMode: 'manual', titleX: (title.cx / scene.board.hw + 1) / 2, titleY: (1 - title.cy / scene.board.hh) / 2, titleHeight: title.h }
    : { ...set, titleMode: 'hidden' };
  const pens = first.pens.map(() => [] as number[][]);
  views.forEach((v, i) => {
    let drawn: number[][][];
    if (i === reuse) drawn = first.pens;
    else {
      const staged: OnStage = (p) => onStage({ ...p, note: `View ${i + 1} of ${views.length}${p.note ? `: ${p.note}` : ''}` });
      const cam = viewCamera(base, placed, v);
      drawn = render({ ...scene, set: { ...placed, zoom: placed.zoom * viewZoom(v) }, cam, target: viewTarget(base, cam, scene.target) }, staged, tally).pens;
    }
    // Copies, moved onto its sheet: the 1× drawing's own strokes stay where likeness is scored.
    const [ox, oy] = panelOrigin(l, i);
    drawn.forEach((lines, p) => {
      for (const line of lines) {
        const moved = new Array<number>(line.length);
        for (let k = 0; k < line.length; k += 2) {
          moved[k] = line[k] + ox;
          moved[k + 1] = line[k + 1] + oy;
        }
        pens[p].push(moved);
      }
    });
  });
  return { base: first, pens };
}
