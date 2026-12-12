/**
 * A board laid out from a picture, so that the drawing seen from a step away looks like it.
 * The picture is read into a target (`image-read.ts`); the board is sized to the sheet
 * (`board.ts`), zoned into functional blocks to match the target (`zones.ts`), populated
 * (`place.ts`), routed (`route.ts`) and lettered (`silk.ts`). See docs/architecture.md.
 */
import { cellAt, LOGIC, POUR, POWER, CORE, ZONES, boardAspect, boardOutline, boardSize, THICKNESS, type Board, type Plan } from './board';
import { topPaths } from './recipes';
import { ImageSpace } from './image-space';
import { fitImage, toImage } from './image-fit';
import { Camera } from './camera';
import { readImage, toneAt, type Lay, type Target } from './image-read';
import type { Grid } from './image-tone';
import type { Picture } from './picture';
import { place, type PartTuning, type Placement } from './place';
import type { BankReport } from './circuits';
import { route, type Flow } from './route';
import { boardName, REFERENCE_SETTINGS, type Settings } from './settings';
import { silkscreen } from './silk';
import { render } from './render';
import { drawnTone, retune } from './tune';
import { planBoard } from './zones';
import { activeMasks, LAYOUT_KEYS, mainValue, MASK_KEYS, MaskField, masksKey, READ_KEYS, type MaskKey, type ZoneCircle } from './image-masks';
import { activePins, isBlock, PIN_KINDS, pinsKey, placePins, type PinOutcomes, type PlacedPin } from './image-pins';
import { apply, pictureMap, type PictureMap } from './image-map';
import { tintKey, tintPicture } from './image-tint';
import { hash } from './rng';
import { ART_KEYS, placeArt, type ArtSource, type BoardArt } from './art';

/**
 * The settings masks vary over the drawing: on the board's own grid (board mm), and on the
 * target's grid (sheet mm) for what is read off the picture where it shows.
 */
export type SceneMasks = { board?: MaskField; sheet?: MaskField };

/** Everything a drawing needs: its settings, the camera, the target and the board, and the settings masks vary. */
export type Scene = { set: Settings; cam: Camera; target: Target; board: Board; masks?: SceneMasks; /** The picture with its masks' tints, when any tints it. */ tinted?: Picture };

/** Local masks, pins and artwork that steer the layout. */
export type Steer = {
  field?: MaskField;
  /** The highlight cutoff at each cell of the projected target when masks vary it. */
  cutoffs?: Float32Array;
  pins: PlacedPin[];
  blocks: { id: string; zone: number; x: number; y: number }[];
  art?: BoardArt;
};

/** Mask settings drawn on the target's grid rather than the board's. */
const SHEET_KEYS = ['imageHatching', 'imageHighlight'] as const satisfies readonly MaskKey[];
/** Mask settings read on the board's grid. */
const BOARD_KEYS = MASK_KEYS.filter((k) => !(READ_KEYS as readonly MaskKey[]).includes(k) && !(SHEET_KEYS as readonly MaskKey[]).includes(k));
/** Most cells in the board's mask grid. */
const FIELD_CELLS = 2.5e5;

/** Settings the target depends on. Colour zoning uses the reference pens on white paper, so pens never move a part. */
const LOOK: (keyof Settings)[] = ['imageFit', 'imageFocus', 'imageLight', 'imageContrast', 'imageColour', 'mono', 'sheet', 'landscape', 'margin', 'panelMode', 'panelCols', 'panelRows', 'panelGap', 'boardEdge', 'zoom', 'bearing', 'tilt', 'heightScale'];
/** Settings the layout depends on; the rest only change how it's drawn. */
const LAYOUT: (keyof Settings)[] = [...LOOK, 'pour', 'pourForm', 'pourRound', 'pourLeast', 'pourMost', 'penWidth', 'detail', 'zoom', 'bearing', 'tilt', 'heightScale', 'boardEdge', 'cornerRadius', 'era', 'density', 'smallParts', 'mediumParts', 'largeParts', 'partsOff', 'exotics', 'partRules', 'routing', 'contours', 'buses', 'traceCorners', 'traceWidth', 'bundling', 'meanders', 'teardrops', 'blockSize', 'mixBare', 'mixPour', 'mixTraces', 'mixPassives', 'mixLogic', 'mixCore', 'mixPower', 'alignment', 'repetition', 'spacing', 'techGroups', 'connectors', 'connectorEdges', 'sizeTone', 'likeness', 'mountingHoles', 'heatsinks', 'designators', 'boardName', 'imageName', 'seed'];

const keyOf = (pic: Picture, set: Settings, keys: readonly (keyof Settings)[]) => JSON.stringify([pic.id, ...keys.map((k) => set[k])]);

let tinted: { key: string; picture: Picture } | null = null;
let read: { key: string; target: Target } | null = null;
let laid: { key: string; board: Board } | null = null;
let fields: { key: string; board?: MaskField; sheet?: MaskField } | null = null;
let artwork: { key: string; art: BoardArt } | null = null;

/**
 * Lay out the board for a picture, reusing the last target and layout where the settings allow.
 * `art` is the artwork `set.art` names, when there is one to lay the board out round.
 */
export function boardScene(pic: Picture, set: Settings, note: (text: string) => void = () => {}, circuits = false, art?: ArtSource, reportLinks = false): Scene {
  const cam = new Camera(set);
  const size = boardSize(cam, set, set.boardEdge ? boardAspect(pic) : undefined);
  const layoutSet = circuits ? {...set,pour:true,mono:false} : set;
  // Views are laid out on one sheet, whatever the tiles would be; the views themselves only redraw.
  const keySet: Settings = set.panelMode === 'views' ? { ...layoutSet, panelCols: 1, panelRows: 1, panelGap: 0 } : layoutSet;
  const map = pictureMap(cam, set, pic, size);
  // The picture with its masks' tints, read in its place.
  const tint = tintKey(set.imageMasks);
  if (!tint) tinted = null;
  else if (tinted?.key !== pic.id + tint) tinted = { key: pic.id + tint, picture: tintPicture(pic, set.imageMasks) };
  const source = tinted?.picture ?? pic;
  const readMasks = masksKey(set.imageMasks, READ_KEYS);
  const lookKey = keyOf(pic, keySet, LOOK) + readMasks + tint;
  if (read?.key !== lookKey) {
    note('Reading the image');
    const lay = set.boardEdge ? onBoard(cam, pic, size, set) : undefined;
    const varied = readMasks ? (g: Grid) => new MaskField(set.imageMasks, set, g, map.toPicture, pic) : undefined;
    read = { key: lookKey, target: readImage(source, { ...layoutSet, pens: REFERENCE_SETTINGS.pens, customBackground: false }, cam.rect, lay, varied) };
  }
  const target = read.target;
  const masks = maskFields(set, pic, map, size, target, lookKey);
  const pins = placePins(set.imagePins, map);
  const blocks = activePins(set.imagePins).filter((p) => isBlock(p.kind)).map((p) => {
    const [x, y] = apply(map.toBoard, p.x * map.w, p.y * map.h);
    return { id: p.id, zone: ZONES.indexOf(PIN_KINDS[p.kind].zone!), x, y };
  });
  const routing = masks.board?.peak('routing') ?? set.routing;
  const reserved = routing > 0 ? [mainValue(set, 'imageHighlight'), masksKey(set.imageMasks, !circuits && routing > 4 ? ['imageHighlight', 'heightScale'] : ['imageHighlight'])] : null;
  const laidArt = boardArt(set, map, size, art);
  const layoutKey = keyOf(pic, keySet, LAYOUT) + JSON.stringify([circuits, reserved, laidArt ? ART_KEYS.map((k) => set[k]) : null, reportLinks]) + masksKey(set.imageMasks, [...READ_KEYS, ...LAYOUT_KEYS], true) + tint + pinsKey(set.imagePins);
  if (laid?.key !== layoutKey) {
    const cutoffs = routing > 0 ? masks.sheet?.field('imageHighlight') ?? undefined : undefined;
    laid = { key: layoutKey, board: layout(cam, target, layoutSet, note, undefined, size, circuits, { field: masks.board, cutoffs, pins, blocks, art: laidArt }, reportLinks) };
  }
  return { set, cam, target, board: laid.board, masks, tinted: tinted?.picture };
}

/** The artwork on the board, placed again only when it, its settings, the board or the view change. */
function boardArt(set: Settings, map: PictureMap, size: [number, number], art?: ArtSource): BoardArt | undefined {
  if (!set.art || art?.id !== set.art) return undefined;
  const key = JSON.stringify([ART_KEYS.map((k) => set[k]), map, size]);
  if (artwork?.key !== key) artwork = { key, art: placeArt(art.geometry, set, map, size) };
  return artwork.art;
}

/** The masks' fields over the board and over the target, made again only when the masks, the board or the view change. */
function maskFields(set: Settings, pic: Picture, map: PictureMap, [hw, hh]: [number, number], target: Target, lookKey: string): SceneMasks {
  const circles: ZoneCircle[] = activePins(set.imagePins).filter((p) => isBlock(p.kind)).map((p) => ({ zone: PIN_KINDS[p.kind].zone!, x: p.x, y: p.y, r: p.r, feather: p.feather }));
  const boardKey = masksKey(set.imageMasks, BOARD_KEYS, true);
  const sheetKey = masksKey(set.imageMasks, SHEET_KEYS);
  const key = JSON.stringify([boardKey, sheetKey, circles, map, lookKey, BOARD_KEYS.map((k) => set[k]), sheetKey && SHEET_KEYS.map((k) => mainValue(set, k))]);
  if (fields?.key === key) return fields;
  const out: { key: string; board?: MaskField; sheet?: MaskField } = { key };
  if (boardKey || circles.length) {
    const cell = Math.max(0.5, Math.sqrt((4 * hw * hh) / FIELD_CELLS));
    const W = Math.ceil((2 * hw) / cell), H = Math.ceil((2 * hh) / cell);
    out.board = new MaskField(activeMasks(set.imageMasks), set, { x0: -hw, y0: -hh, cell, W, H }, map.fromBoard, pic, circles);
  }
  if (sheetKey) out.sheet = new MaskField(set.imageMasks, set, target, map.toPicture, pic);
  fields = out;
  return out;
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
export function layout(cam: Camera, target: Target, set: Settings, note: (text: string) => void = () => {}, force?: (plan: Plan) => void, size = boardSize(cam, set), circuits = false, steer: Steer = { pins: [], blocks: [] }, reportLinks = false): Board {
  const [hw, hh] = size;
  const field = steer.field;
  const art = steer.art;
  const r = set.boardEdge ? Math.min(set.cornerRadius, hw * 0.3, hh * 0.3) : 0;
  note('Planning the blocks');
  const plan = planBoard(hw, hh, cam, target, set, circuits, field);
  force?.(plan);
  // A block pin is made where the cell under it became its block.
  const outcomes: PinOutcomes = {};
  for (const b of steer.blocks) {
    const c = cellAt(plan, b.x, b.y);
    outcomes[b.id] = c >= 0 && plan.zone[c] === b.zone;
  }
  const flow = flowOf(cam, target, plan);
  // The reference pens and layers, so that what is measured to place parts never hangs on how the board is drawn.
  const reference = {
    pens: REFERENCE_SETTINGS.pens,
    mono: false,
    customLayerPens: false,
    customBackground: false,
    shadows: true,
    topHatch: true,
    shadeWalls: true,
    leads: true,
    silkscreen: true,
    sunAngle: REFERENCE_SETTINGS.sunAngle,
    sunHeight: REFERENCE_SETTINGS.sunHeight,
    imageHatching: REFERENCE_SETTINGS.imageHatching,
  };
  const quiet: Settings = { ...set, ...(circuits ? reference : {}), titleMode: 'auto', frame: false, marginalia: false, humanize: 0, imagePreserveSpace: false };
  const base = { hw, hh, r, thickness: THICKNESS, edge: set.boardEdge, outline: boardOutline(hw, hh, r), plan, art };
  /** The tone of a placement drawn in `look`, with its assemblies' copper but no other. */
  const drawPlaced = (placed: Placement, look: Settings) => {
    const traces = placed.assemblies.flatMap((g) => g.connections.flatMap((c) => topPaths(c).map((pts) => ({ pts, width: c.width, net: 0 }))));
    const drawing = render({ set: look, cam, target, board: { ...base, ...placed, traces, vias: [], silk: [], text: [], pour: [] }, masks: { board: field } });
    return drawnTone(drawing.pens, target, look);
  };
  const measure = (placed: Placement) => drawPlaced(placed, { ...quiet, pour: false });
  // The classic layout's fillers are tuned to the picture on a drawing in the reference pens and layers, without pour.
  const plain: Settings = { ...quiet, ...reference, pour: false };
  const likeness = field ? field.peak('likeness') : set.likeness;
  const tuneParts: PartTuning | undefined = circuits || force || likeness <= 0 ? undefined : { cam, target, measure: (placed) => drawPlaced(placed, plain) };
  const populate = (): Board => {
    // Use the same projected paper and pen footprint as the final render, including local cutoffs.
    const cutoff = steer.cutoffs ?? (set.imagePreserveSpace ? set.imageHighlight : null);
    const routing = field?.peak('routing') ?? set.routing;
    const space = cutoff !== null && routing > 0 ? new ImageSpace(target, cutoff, set.penWidth) : undefined;
    const paperClear = space && ((x: number, y: number) => !space.keeps(cam.sx(x, y), cam.sy(x, y, 0)));
    const bankReport: BankReport | undefined = reportLinks ? { cells: [], candidates: [] } : undefined;
    const stripTurns: number[] | undefined = reportLinks ? [] : undefined;
    const guidance = circuits ? { cam, flow, target, measure } : routing > 4 ? { cam, flow, target, strips: true, paperClear, bankReport, stripTurns } : undefined;
    const placed = place(hw, hh, plan, set, set.boardEdge, guidance, field, steer.pins, outcomes, art?.keep, tuneParts, flow);
    reseed(placed.parts, steer.pins, outcomes);
    const keepClear = circuits
      ? (x: number, y: number) => (toneAt(target, cam.sx(x, y), cam.sy(x, y, 0)) ?? 1) > 0.96
      : set.era > 0 && set.imagePreserveSpace && routing > 1 ? paperClear : undefined;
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
      keepClear,
      field,
      art?.keep,
      reportLinks,
      paperClear
    );
    if (routed.routingReport && bankReport) routed.routingReport.banks = bankReport;
    if (routed.routingReport && stripTurns) routed.routingReport.stripTurns = stripTurns;
    const designate = field?.varies('designators') ? (x: number, y: number) => field.on('designators', x, y) : set.designators;
    const board = { ...base, ...placed, ...routed };
    return { ...board, pour: [], ...silkscreen(board, cam, boardName(set), set.seed, designate) };
  };

  note('Placing and routing');
  const board = populate();
  if (circuits) finishPour(board);
  // Draw it, see where it misses the image, and pour copper closer or sparser to match.
  const poured = field ? field.peak('pour') >= 0.5 : set.pour;
  const passes = force || likeness <= 0 || !poured ? 0 : TUNE_PASSES;

  for (let i = 0; i < passes; i++) {
    note(`Matching the image, ${i + 1} of ${passes}`);
    const drawing = render({ set: quiet, cam, target, board, masks: { board: field } });
    retune(plan, cam, target, drawnTone(drawing.pens, target, quiet), set, field);
    if (circuits) finishPour(board);
  }
  board.pins = outcomes;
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

/** Salt for a seed pin's own stream of looks. */
const SEED_PIN = 7307;

/**
 * Seed pins: the part under each pin, or the nearest within reach of it, takes a seed of its own
 * for its looks, and new markings from the same seed.
 */
function reseed(parts: Board['parts'], pins: readonly PlacedPin[], outcomes: PinOutcomes): void {
  for (const pin of pins) {
    if (pin.kind !== 'seed') continue;
    // The part whose courtyard holds the pin, nearest centre first, else the nearest courtyard within reach.
    let best = -1, bs = Infinity;
    parts.forEach((p, i) => {
      const out = Math.max(0, Math.abs(pin.x - p.x) - p.cx, Math.abs(pin.y - p.y) - p.cy);
      const score = out > 0 ? SEED_REACH + out : Math.hypot(pin.x - p.x, pin.y - p.y) / 1e3;
      if (out <= SEED_REACH && score < bs) [best, bs] = [i, score];
    });
    outcomes[pin.id] = best >= 0;
    if (best < 0) continue;
    const p = parts[best];
    const seed = pin.seed ?? 1;
    p.seed = Math.floor(hash(seed, SEED_PIN) * 1e9);
    p.own = true;
  }
}

/** How far from a seed pin its part may stand, mm. */
const SEED_REACH = 1.5;

/** How many times a board is drawn and laid out again to match its image. */
const TUNE_PASSES = 3;

/** Which way the image's lines run over each plan cell, turned from the sheet onto the board. */
function flowOf(cam: Camera, t: Target, plan: Board['plan']): Flow {
  const n = plan.W * plan.H;
  const dx = new Float32Array(n), dy = new Float32Array(n), strength = new Float32Array(n);
  const targetCell = (x: number, y: number) => {
    const sx = cam.sx(x, y), sy = cam.sy(x, y, 0);
    const cx = Math.floor((sx - t.x0) / t.cell), cy = Math.floor((sy - t.y0) / t.cell);
    return cx < 0 || cy < 0 || cx >= t.W || cy >= t.H ? -1 : cy * t.W + cx;
  };
  for (let k = 0; k < n; k++) {
    const x = plan.x0 + ((k % plan.W) + 0.5) * plan.cell, y = plan.y0 + (Math.floor(k / plan.W) + 0.5) * plan.cell;
    const i = targetCell(x, y);
    if (i < 0) continue;
    // A direction on the sheet (y down) back onto the board plane.
    const u = Math.cos(t.dir[i]), w = Math.sin(t.dir[i]);
    const xr = u / cam.s, yr = -w / (cam.s * cam.sa);
    const bx = xr * cam.cb + yr * cam.sb, by = -xr * cam.sb + yr * cam.cb;
    const l = Math.hypot(bx, by) || 1;
    dx[k] = bx / l;
    dy[k] = by / l;
    strength[k] = t.coherence[i] * t.weight[i];
  }
  return {
    dx, dy, strength,
    toneAt(x, y) {
      const i = targetCell(x, y);
      return i >= 0 && t.weight[i] >= 0.5 ? t.tone[i] : null;
    },
  };
}
