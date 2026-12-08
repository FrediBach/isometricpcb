/**
 * A board laid out from a picture, so that the drawing seen from a step away looks like it.
 * The picture is read into a target (`image-read.ts`); the board is sized to the sheet
 * (`board.ts`), zoned into functional blocks to match the target (`zones.ts`), populated
 * (`place.ts`), routed (`route.ts`) and lettered (`silk.ts`). See docs/architecture.md.
 */
import { cellAt, LOGIC, POUR, POWER, CORE, ASPECT, boardOutline, boardSize, THICKNESS, type Board, type Plan } from './board';
import { topPaths } from './recipes';
import { ImageSpace } from './image-space';
import { fitImage, toImage } from './image-fit';
import { Camera } from './camera';
import { readImage, toneAt, type Lay, type Target } from './image-read';
import type { Picture } from './picture';
import { place, type Placement } from './place';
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
const LAYOUT: (keyof Settings)[] = [...LOOK, 'pour', 'penWidth', 'detail', 'zoom', 'bearing', 'tilt', 'heightScale', 'boardEdge', 'cornerRadius', 'era', 'density', 'smallParts', 'mediumParts', 'largeParts', 'routing', 'contours', 'blockSize', 'likeness', 'mountingHoles', 'heatsinks', 'designators', 'boardName', 'imageName', 'seed'];

const keyOf = (pic: Picture, set: Settings, keys: readonly (keyof Settings)[]) => JSON.stringify([pic.id, ...keys.map((k) => set[k])]);

/** Use the same reserved paper for through-hole links and their final pen strokes. */
function routingCutoff(set: Settings, circuits: boolean): number | null {
  return !circuits && set.era > 0 && set.routing > 1 && set.imagePreserveSpace ? set.imageHighlight : null;
}

let read: { key: string; target: Target } | null = null;
let laid: { key: string; board: Board } | null = null;

/** Lay out the board for a picture, reusing the last target and layout where the settings allow. */
export function boardScene(pic: Picture, set: Settings, note: (text: string) => void = () => {}, circuits = false): Scene {
  const cam = new Camera(set);
  const size = boardSize(cam, set, set.boardEdge ? boardAspect(pic) : undefined);
  const layoutSet = circuits ? {...set,pour:true,mono:false} : set;
  const lookKey = keyOf(pic, layoutSet, LOOK);
  if (read?.key !== lookKey) {
    note('Reading the image');
    read = { key: lookKey, target: readImage(pic, { ...layoutSet, pens: DEFAULT_SETTINGS.pens, customBackground: false }, cam.rect, set.boardEdge ? onBoard(cam, pic, size, set) : undefined) };
  }
  const target = read.target;
  const reserved = routingCutoff(set, circuits);
  const layoutKey = keyOf(pic, layoutSet, LAYOUT) + JSON.stringify([circuits, reserved]);
  if (laid?.key !== layoutKey) laid = { key: layoutKey, board: layout(cam, target, layoutSet, note, undefined, size, circuits) };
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
export function layout(cam: Camera, target: Target, set: Settings, note: (text: string) => void = () => {}, force?: (plan: Plan) => void, size = boardSize(cam, set), circuits = false): Board {
  const [hw, hh] = size;
  const r = set.boardEdge ? Math.min(set.cornerRadius, hw * 0.3, hh * 0.3) : 0;
  note('Planning the blocks');
  const plan = planBoard(hw, hh, cam, target, set, circuits);
  force?.(plan);
  const flow = flowOf(cam, target, plan);
  const canonical = circuits
    ? {
        pens: DEFAULT_SETTINGS.pens,
        mono: false,
        customLayerPens: false,
        customBackground: false,
        shadows: true,
        topHatch: true,
        shadeWalls: true,
        leads: true,
        silkscreen: true,
        sunAngle: DEFAULT_SETTINGS.sunAngle,
        sunHeight: DEFAULT_SETTINGS.sunHeight,
        imageHatching: DEFAULT_SETTINGS.imageHatching,
      }
    : {};
  const quiet: Settings = { ...set, ...canonical, frame: false, marginalia: false, humanize: 0, imagePreserveSpace: false };
  const base = { hw, hh, r, thickness: THICKNESS, edge: set.boardEdge, outline: boardOutline(hw, hh, r), plan };
  const measure = (placed: Placement) => {
    const traces = placed.assemblies.flatMap((g) =>
      g.connections.flatMap((c) => {
        return topPaths(c).map((pts) => ({ pts, width: c.width, net: 0 }));
      })
    );
    const drawing = render({ set: { ...quiet, pour: false }, cam, target, board: { ...base, ...placed, traces, vias: [], silk: [], text: [], pour: [] } });
    return drawnTone(drawing.pens, target, quiet);
  };
  const populate = (): Board => {
    const placed = place(hw, hh, plan, set, set.boardEdge, circuits ? { cam, flow, target, measure } : undefined);
    const cutoff = routingCutoff(set, circuits);
    const space = cutoff === null ? undefined : new ImageSpace(target, cutoff, set.penWidth);
    const keepClear = circuits
      ? (x: number, y: number) => (toneAt(target, cam.sx(x, y), cam.sy(x, y, 0)) ?? 1) > 0.96
      : space && ((x: number, y: number) => !space.keeps(cam.sx(x, y), cam.sy(x, y, 0)));
    const routed = route(
      hw,
      hh,
      placed.parts,
      placed.pads,
      placed.holes,
      plan,
      set,
      flow,
      placed.assemblies,
      keepClear
    );
    const silk = silkscreen(hw, hh, placed.parts, plan, boardName(set), set.seed, set.zoom, set.designators);
    return { ...base, ...placed, ...routed, pour: [], ...silk };
  };

  note('Placing and routing');
  const board = populate();
  if (circuits) finishPour(board);
  // Draw it, see where it misses the image, and pour copper closer or sparser to match.
  const passes = force || set.likeness <= 0 || !set.pour ? 0 : TUNE_PASSES;

  for (let i = 0; i < passes; i++) {
    note(`Matching the image, ${i + 1} of ${passes}`);
    const drawing = render({ set: quiet, cam, target, board });
    retune(plan, cam, target, drawnTone(drawing.pens, target, quiet), set);
    if (circuits) finishPour(board);
  }
  return board;
}

/** Reserve finishing copper for contiguous planes outside routed assembly corridors. */
function finishPour(board: Board): void {
  const p = board.plan;
  const blocked = new Uint8Array(p.zone.length);
  for (const g of board.assemblies ?? [])
    for (const c of g.connections)
      if (Math.hypot(c.pts.at(-2)! - c.pts[0], c.pts.at(-1)! - c.pts[1]) > p.cell * 3)
        for (let j = 2; j < c.pts.length; j += 2) {
          const x = c.pts[j - 2],
            y = c.pts[j - 1],
            dx = c.pts[j] - x,
            dy = c.pts[j + 1] - y;
          const n = Math.ceil((Math.hypot(dx, dy) / p.cell) * 2);
          for (let i = 0; i <= n && n > 0; i++) {
            const k = cellAt(p, x + (dx * i) / n, y + (dy * i) / n);
            if (k >= 0) blocked[k] = 1;
          }
        }
  let sum = 0,
    area = 0;
  for (let k = 0; k < p.zone.length; k++) {
    const z = p.zone[k];
    const broad =
      k >= p.W &&
      k < (p.H - 1) * p.W &&
      k % p.W > 0 &&
      k % p.W < p.W - 1 &&
      [k - 1, k + 1, k - p.W, k + p.W].every((n) => p.weight[n] > 0.5 && p.tone[n] < 0.88);
    const neighbour =
      (k % p.W && p.zone[k - 1] === z) || (k >= p.W && p.zone[k - p.W] === z) || (k % p.W < p.W - 1 && p.zone[k + 1] === z) || p.zone[k + p.W] === z;
    if (blocked[k] || (!broad && (!neighbour || (z !== POUR && z !== POWER && z !== CORE && z !== LOGIC))) || p.weight[k] < 0.5 || p.tone[k] > 0.85)
      p.pour[k] = 0;
    else p.pour[k] = Math.min(1.15, p.pour[k]);
    sum += p.pour[k];
    if (p.weight[k] > 0) area++;
  }
  // The density integral bounds hatch length at this camera's line spacing.
  const budget = area * 0.42;
  if (sum > budget) for (let k = 0; k < p.pour.length; k++) p.pour[k] *= budget / sum;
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
