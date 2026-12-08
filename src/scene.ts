/**
 * A board laid out from a picture, so that the drawing seen from a step away looks like it.
 * The picture is read into a target (`image-read.ts`); the board is sized to the sheet
 * (`board.ts`), zoned into functional blocks to match the target (`zones.ts`), populated
 * (`place.ts`), routed (`route.ts`) and lettered (`silk.ts`). See docs/architecture.md.
 */
import { ASPECT, boardOutline, boardSize, THICKNESS, type Board, type Plan } from './board';
import { fitImage, toImage } from './image-fit';
import { Camera } from './camera';
import { readImage, type Lay, type Target } from './image-read';
import type { Picture } from './picture';
import { place } from './place';
import { route, type Flow } from './route';
import { boardName, DEFAULT_SETTINGS, type Settings } from './settings';
import { silkscreen } from './silk';
import { render } from './render';
import { drawnTone, retune } from './tune';
import { planBoard } from './zones';

/** Everything a drawing needs: its settings, the camera, the target and the board. */
export type Scene = { set: Settings; cam: Camera; target: Target; board: Board };

/** Settings the target depends on. Colour zoning uses the Classic pens on white paper, so pens never move a part. */
const LOOK: (keyof Settings)[] = ['imageFit', 'imageFocus', 'imageLight', 'imageContrast', 'imageColour', 'mono', 'sheet', 'landscape', 'margin', 'marginalia', 'panelCols', 'panelRows', 'panelGap', 'boardEdge', 'zoom', 'bearing', 'tilt', 'heightScale'];
/** Settings the layout depends on; the rest only change how it's drawn. */
const LAYOUT: (keyof Settings)[] = [...LOOK, 'pour', 'penWidth', 'detail', 'zoom', 'bearing', 'tilt', 'heightScale', 'boardEdge', 'cornerRadius', 'era', 'density', 'routing', 'contours', 'blockSize', 'likeness', 'mountingHoles', 'heatsinks', 'designators', 'boardName', 'imageName', 'seed'];

const keyOf = (pic: Picture, set: Settings, keys: readonly (keyof Settings)[]) => JSON.stringify([pic.id, ...keys.map((k) => set[k])]);

let read: { key: string; target: Target } | null = null;
let laid: { key: string; board: Board } | null = null;

/** Lay out the board for a picture, reusing the last target and layout where the settings allow. */
export function boardScene(pic: Picture, set: Settings, note: (text: string) => void = () => {}): Scene {
  const cam = new Camera(set);
  const size = boardSize(cam, set, set.boardEdge ? boardAspect(pic) : undefined);
  const lookKey = keyOf(pic, set, LOOK);
  if (read?.key !== lookKey) {
    note('Reading the image');
    read = { key: lookKey, target: readImage(pic, { ...set, pens: DEFAULT_SETTINGS.pens, customBackground: false }, cam.rect, set.boardEdge ? onBoard(cam, pic, size, set) : undefined) };
  }
  const target = read.target;
  const layoutKey = keyOf(pic, set, LAYOUT);
  if (laid?.key !== layoutKey) laid = { key: layoutKey, board: layout(cam, target, set, note, undefined, size) };
  return { set, cam, target, board: laid.board };
}

/** The proportions of a board made from a picture: the picture's own, within what boards come in. */
export function boardAspect(pic: Pick<Picture, 'w' | 'h'>): number {
  return Math.max(ASPECT[0], Math.min(ASPECT[1], pic.w / pic.h));
}

/**
 * Where the picture lies when it is laid on the board: on the board's top face, its top along the
 * board's far edge, seen in the drawing's perspective. Fill crops it to the board round its focus
 * (when the board couldn't take its proportions); Fit shows it whole with bare board beside it.
 */
export function onBoard(cam: Camera, pic: Pick<Picture, 'w' | 'h'>, [hw, hh]: [number, number], set: Pick<Settings, 'imageFit' | 'imageFocus'>): Lay {
  const placed = fitImage([-hw, -hh, hw, hh], pic.w, pic.h, set.imageFit, set.imageFocus);
  return {
    at: (sx, sy) => {
      const [x, y] = cam.ground(sx, sy);
      if (Math.abs(x) > hw || Math.abs(y) > hh) return null;
      // Board y runs up, image rows down.
      return toImage(placed, x, -y);
    },
    ppm: placed.ppm / (cam.s * cam.sa),
  };
}

/** The board itself, from the target. `force` can change the plan before anything is placed (the calibration lab's hook). */
export function layout(cam: Camera, target: Target, set: Settings, note: (text: string) => void = () => {}, force?: (plan: Plan) => void, size = boardSize(cam, set)): Board {
  const [hw, hh] = size;
  const r = set.boardEdge ? Math.min(set.cornerRadius, hw * 0.3, hh * 0.3) : 0;
  note('Planning the blocks');
  const plan = planBoard(hw, hh, cam, target, set);
  force?.(plan);
  const flow = flowOf(cam, target, plan);
  const populate = (): Board => {
    const placed = place(hw, hh, plan, set, set.boardEdge);
    const routed = route(hw, hh, placed.parts, placed.pads, placed.holes, plan, set, flow);
    const silk = silkscreen(hw, hh, placed.parts, plan, boardName(set), set.seed, set.zoom, set.designators);
    return { hw, hh, r, thickness: THICKNESS, edge: set.boardEdge, outline: boardOutline(hw, hh, r), plan, ...placed, ...routed, pour: [], ...silk };
  };
  note('Placing and routing');
  const board = populate();
  // Draw it, see where it misses the image, and pour copper closer or sparser to match.
  const passes = force || set.likeness <= 0 || !set.pour ? 0 : TUNE_PASSES;
  const quiet: Settings = { ...set, frame: false, marginalia: false, humanize: 0, imagePreserveSpace: false };
  for (let i = 0; i < passes; i++) {
    note(`Matching the image, ${i + 1} of ${passes}`);
    const drawing = render({ set: quiet, cam, target, board });
    retune(plan, cam, target, drawnTone(drawing.pens, target, quiet), set);
  }
  return board;
}

/** How many times a board is drawn and laid out again to match its image. */
const TUNE_PASSES = 3;

/** Which way the image's lines run over each plan cell, turned from the sheet onto the board. */
function flowOf(cam: Camera, t: Target, plan: Board['plan']): Flow {
  const n = plan.W * plan.H;
  const dx = new Float32Array(n), dy = new Float32Array(n), strength = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const x = plan.x0 + ((k % plan.W) + 0.5) * plan.cell, y = plan.y0 + (Math.floor(k / plan.W) + 0.5) * plan.cell;
    const sx = cam.sx(x, y), sy = cam.sy(x, y, 0);
    const cx = Math.floor((sx - t.x0) / t.cell), cy = Math.floor((sy - t.y0) / t.cell);
    if (cx < 0 || cy < 0 || cx >= t.W || cy >= t.H) continue;
    const i = cy * t.W + cx;
    // A direction on the sheet (y down) back onto the board plane.
    const u = Math.cos(t.dir[i]), w = Math.sin(t.dir[i]);
    const xr = u / cam.s, yr = -w / (cam.s * cam.sa);
    const bx = xr * cam.cb + yr * cam.sb, by = -xr * cam.sb + yr * cam.cb;
    const l = Math.hypot(bx, by) || 1;
    dx[k] = bx / l;
    dy[k] = by / l;
    strength[k] = t.coherence[i] * t.weight[i];
  }
  return { dx, dy, strength };
}
