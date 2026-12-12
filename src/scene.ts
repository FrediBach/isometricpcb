/**
 * A board laid out from a picture, so that the drawing seen from a step away looks like it.
 * The picture is read into a target (`image-read.ts`); the board is sized to the sheet
 * (`board.ts`), zoned into functional blocks to match the target (`zones.ts`), populated
 * (`place.ts`), routed (`route.ts`) and lettered (`silk.ts`). See docs/architecture.md.
 */
import { cellAt, LOGIC, PASSIVES, POUR, POWER, CORE, ZONES, boardAspect, boardOutline, boardSize, THICKNESS, type Board, type Plan } from './board';
import { topPaths } from './recipes';
import { ImageSpace } from './image-space';
import { fitImage, toImage } from './image-fit';
import { Camera } from './camera';
import { readImage, toneAt, type Lay, type Target } from './image-read';
import type { Grid } from './image-tone';
import type { Picture } from './picture';
import { partUnder, place, type PartTuning, type Placement } from './place';
import type { BankReport } from './circuits';
import { route, type Flow } from './route';
import { boardName, REFERENCE_SETTINGS, type Settings } from './settings';
import { SILK_EDGE, silkscreen } from './silk';
import { render } from './render';
import { drawnTone, retune } from './tune';
import { planBoard } from './zones';
import { activeMasks, LAYOUT_KEYS, mainValue, MASK_KEYS, MaskField, masksKey, READ_KEYS, type MaskKey, type ZoneCircle } from './image-masks';
import { activePins, dropPins, isBlock, PIN_KINDS, pinsKey, placePins, type PinOutcomes, type PlacedPin } from './image-pins';
import { apply, boardProjection, compose, pictureMap, type PictureMap } from './image-map';
import { tintKey, tintPicture } from './image-tint';
import { hash } from './rng';
import { ART_KEYS, placeArt, type ArtKeep, type ArtSource, type BoardArt } from './art';
import { autoMotif, placeMotif } from './art-placement';
import { activeDecks, anchors, ROLES, siteFrame, boardTarget, coverMap, levelAt, onDeck, pinOnDeck, cutNotches, deckOutline, deckSettings, editableSpec, mainCamera, outlineKeep, siteDecks, takenFrom, underKeep, undersOn, type Deck, type DeckSite, type DeckSpec, type LinkPart, type PlaceStack, type SiteContext, type Under } from './stack';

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
  /** The main board's picture map when the plan chooses a design and its position. */
  motifMap?: PictureMap;
  /** Ground placement and routing keep off, in place of the art's: a shaped deck's outside, the ground under a castellated deck. */
  keep?: ArtKeep;
  /** A deck's outline and its silkscreen's, where it is not a rectangle. */
  shaped?: { outline: number[]; inner: number[] };
  /** A deck's board thickness, mm, where it is not the usual. */
  thickness?: number;
  /** The name a deck letters on its silkscreen, in place of the board's; '' for none. */
  name?: string;
  /** Every pin but block pins where it was dropped on the main board, so a pin over a deck can move onto it. */
  dropped?: PlacedPin[];
  /** The field of masks' settings over a deck: its camera, its settings and its half sizes. */
  fieldOn?: (cam: Camera, set: Settings, size: [number, number]) => MaskField | undefined;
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
const LAYOUT: (keyof Settings)[] = [...LOOK, 'pour', 'pourForm', 'pourRound', 'pourLeast', 'pourMost', 'penWidth', 'detail', 'zoom', 'bearing', 'tilt', 'heightScale', 'boardEdge', 'cornerRadius', 'era', 'density', 'smallParts', 'mediumParts', 'largeParts', 'partsOff', 'exotics', 'partRules', 'routing', 'contours', 'buses', 'traceCorners', 'traceWidth', 'bundling', 'meanders', 'teardrops', 'blockSize', 'mixBare', 'mixPour', 'mixTraces', 'mixPassives', 'mixLogic', 'mixCore', 'mixPower', 'alignment', 'repetition', 'spacing', 'techGroups', 'connectors', 'connectorEdges', 'sizeTone', 'care', 'subCircuits', 'likeness', 'mountingHoles', 'heatsinks', 'designators', 'boardName', 'imageName', 'seed', 'stacking', 'stackMost', 'stackArrange', 'stackSize', 'stackRoles', 'stackLink', 'stackGap', 'decks'];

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
  // Decks standing on the board: the stack's height sizes the board, so the top deck stays in the drawing.
  const { cam, rise } = mainCamera(set);
  const decks = activeDecks(set);
  const size = boardSize(cam, set, set.boardEdge ? boardAspect(pic) : undefined, rise);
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
  const lookKey = keyOf(pic, keySet, LOOK) + readMasks + tint + (rise ? `|${rise}` : '');
  if (read?.key !== lookKey) {
    note('Reading the image');
    const lay = set.boardEdge ? onBoard(cam, pic, size, set) : undefined;
    const varied = readMasks ? (g: Grid) => new MaskField(set.imageMasks, set, g, map.toPicture, pic) : undefined;
    read = { key: lookKey, target: readImage(source, { ...layoutSet, pens: REFERENCE_SETTINGS.pens, customBackground: false }, cam.rect, lay, varied) };
  }
  const target = read.target;
  const masks = maskFields(set, pic, map, size, target, lookKey);
  const pins = placePins(set.imagePins, map);
  const dropped = dropPins(set.imagePins, map);
  const blocks = activePins(set.imagePins).filter((p) => isBlock(p.kind)).map((p) => {
    const [x, y] = apply(map.toBoard, p.x * map.w, p.y * map.h);
    return { id: p.id, zone: ZONES.indexOf(PIN_KINDS[p.kind].zone!), x, y };
  });
  const routing = masks.board?.peak('routing') ?? set.routing;
  const reserved = routing > 0 || set.motif.mode === 'auto' ? [mainValue(set, 'imageHighlight'), masksKey(set.imageMasks, !circuits && routing > 4 ? ['imageHighlight', 'heightScale'] : ['imageHighlight'])] : null;
  const laidArt = boardArt(set, map, size, art);
  const motif = set.motif.mode === 'manual' ? set.motif : set.motif.mode;
  const layoutKey = keyOf(pic, keySet, LAYOUT) + JSON.stringify([circuits, reserved, laidArt ? ART_KEYS.map((k) => set[k]) : null, motif, reportLinks]) + masksKey(set.imageMasks, [...READ_KEYS, ...LAYOUT_KEYS], true) + tint + pinsKey(set.imagePins);
  if (laid?.key !== layoutKey) {
    const cutoffs = reserved ? masks.sheet?.field('imageHighlight') ?? undefined : undefined;
    // Fixed art takes its ground before decks are sited. Auto chooses from what they leave free.
    const steer: Steer = {
      field: masks.board, cutoffs, pins, blocks, dropped,
      art: set.motif.mode === 'manual' ? placeMotif(set.motif, map, size, laidArt) : laidArt,
      motifMap: set.motif.mode === 'auto' ? map : undefined,
      fieldOn: masks.board && ((c, s, size) => deckField(set, s, pic, map, c, size)),
    };
    laid = { key: layoutKey, board: layout(cam, target, layoutSet, note, undefined, size, circuits, steer, reportLinks, decks) };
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

/** Block pins as the circles of the blocks they ask for, in fractions of the picture. */
const blockCircles = (set: Settings): ZoneCircle[] => activePins(set.imagePins).filter((p) => isBlock(p.kind)).map((p) => ({ zone: PIN_KINDS[p.kind].zone!, x: p.x, y: p.y, r: p.r, feather: p.feather }));

/** The grid a field of masks' settings is kept on over a board of half sizes `hw`, `hh`. */
function fieldGrid(hw: number, hh: number): Grid {
  const cell = Math.max(0.5, Math.sqrt((4 * hw * hh) / FIELD_CELLS));
  return { x0: -hw, y0: -hh, cell, W: Math.ceil((2 * hw) / cell), H: Math.ceil((2 * hh) / cell) };
}

/**
 * The masks' field over a deck, in its frame: its top face to the sheet through its camera, then
 * to the picture, so a mask acts on the deck where it shows on the sheet. Its settings mix from the deck's own.
 */
function deckField(set: Settings, own: Settings, pic: Picture, map: PictureMap, cam: Camera, [hw, hh]: [number, number]): MaskField {
  return new MaskField(activeMasks(set.imageMasks), own, fieldGrid(hw, hh), compose(map.toPicture, boardProjection(cam)), pic, blockCircles(set));
}

/** The masks' fields over the board and over the target, made again only when the masks, the board or the view change. */
function maskFields(set: Settings, pic: Picture, map: PictureMap, [hw, hh]: [number, number], target: Target, lookKey: string): SceneMasks {
  const circles = blockCircles(set);
  const boardKey = masksKey(set.imageMasks, BOARD_KEYS, true);
  const sheetKey = masksKey(set.imageMasks, SHEET_KEYS);
  const key = JSON.stringify([boardKey, sheetKey, circles, map, lookKey, BOARD_KEYS.map((k) => set[k]), sheetKey && SHEET_KEYS.map((k) => mainValue(set, k))]);
  if (fields?.key === key) return fields;
  const out: { key: string; board?: MaskField; sheet?: MaskField } = { key };
  if (boardKey || circles.length) out.board = new MaskField(activeMasks(set.imageMasks), set, fieldGrid(hw, hh), map.fromBoard, pic, circles);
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

/** One board of the stack laid out, ready for tuning: its camera, the target it read, its settings and how often tuning draws it. */
type Laid = { board: Board; cam: Camera; set: Settings; field?: MaskField; quiet: Settings; passes: number; circuits: boolean };

/**
 * The board itself, from the target, and the decks standing on it (`decks`, lowest first). `force`
 * can change the plan before anything is placed (the calibration lab's hook). Each board is laid
 * out on its own, in its own frame, from the part of the target that shows it; then the whole
 * stack is drawn and each board's pour tuned towards the picture.
 */
export function layout(cam: Camera, target: Target, set: Settings, note: (text: string) => void = () => {}, force?: (plan: Plan) => void, size = boardSize(cam, set), circuits = false, steer: Steer = { pins: [], blocks: [] }, reportLinks = false, decks: readonly DeckSpec[] = []): Board {
  // Where each deck stands. Where that is left to the layout, a provisional plan of the main board says what the picture asks for.
  const choose = decks.some((d) => !d.at);
  const ctx: SiteContext | undefined = choose
    ? {
        cam, target, hs: set.heightScale,
        plan: planBoard(size[0], size[1], cam, target, set, circuits, steer.field),
        kept: (x0, y0, x1, y1) => !!steer.art?.keep.hits(x0, y0, x1, y1) || steer.pins.some((p) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1),
      }
    : undefined;
  const frame = siteFrame(cam, set, size);
  const sites = decks.length ? siteDecks(decks, set, frame, ctx) : [];
  const standing = sites.filter((d) => !d.report.missing);
  // Which board shows where on the sheet: each reads the target only there.
  const cover = standing.length ? coverMap(target, cam, standing.map((d) => ({ ...d, outline: deckOutline(d) }))) : null;
  const parentOf = (d: DeckSite) => (d.on < 0 ? { hw: size[0], hh: size[1], x: 0, y: 0 } : { hw: standing[d.on].hw, hh: standing[d.on].hh, x: standing[d.on].x, y: standing[d.on].y });
  // Each board's settings, less what the decks above it take from it.
  const mainSet = takenFrom(set, 0, standing);
  const skeletons: Deck[] = standing.map((d, k) => ({ ...d, board: bareDeck(d), set: takenFrom(deckSettings(set, d, parentOf(d)), k + 1, standing) }));
  /** What placement puts down first on a board of the stack, and the ground under its decks, in its frame. */
  const stackOn = (level: number): PlaceStack | undefined => {
    if (!standing.length) return undefined;
    const self = level > 0 ? standing[level - 1] : undefined;
    const [ox, oy] = self ? [self.x, self.y] : [0, 0];
    const children = standing.filter((d) => d.on + 1 === level);
    const local = (l: LinkPart, of?: DeckSite): LinkPart => ({ ...l, x: l.x - ox, y: l.y - oy, of });
    const holes = [...children.flatMap((d) => d.posts), ...(self?.postHoles ? self.posts : [])];
    return {
      holes: holes.map(([x, y]) => [x - ox, y - oy] as [number, number]),
      links: [...children.flatMap((d) => d.lower.map((l) => local(l, d))), ...(self?.upper ?? []).map((l) => local(l))],
      placed: [],
      under: undersOn(level, standing, self ? [self.x, self.y, self.z] : [0, 0, 0]),
    };
  };
  const stacks: (PlaceStack | undefined)[] = [stackOn(0)];
  // Pins and block pins act on the board that shows where they were dropped.
  const moved = new Map<string, number>();
  if (cover) {
    const levelOf = (x: number, y: number) => levelAt(cover, target, cam.sx(x, y), cam.sy(x, y, 0));
    for (const p of [...(steer.dropped ?? []), ...steer.blocks]) {
      const level = levelOf(p.x, p.y);
      if (level) moved.set(p.id, level);
    }
  }
  const mainSteer: Steer = { ...steer, pins: steer.pins.filter((p) => !moved.has(p.id)), blocks: steer.blocks.filter((b) => !moved.has(b.id)) };
  const main = layBoard(cam, cover ? boardTarget(target, cover, 0) : target, mainSet, note, force, size, circuits, mainSteer, reportLinks, stacks[0], skeletons);
  const laid: (Laid | undefined)[] = [main];
  const out: Deck[] = [];
  standing.forEach((d, k) => {
    const level = k + 1;
    // Its link's half on its parent must have found room, or it can't stand there.
    const below = stacks[d.on + 1];
    if (!laid[d.on + 1] || !below?.links.every((l, i) => l.of !== d || below.placed[i])) {
      d.report.missing = true;
      laid.push(undefined);
      stacks.push(undefined);
      return;
    }
    note(`Laying out deck ${level} of ${standing.length}`);
    // A notched deck is cut round what its parent put down under its edge.
    const u = below.under.find((u) => u.deck === d);
    const parentBoard = laid[d.on + 1]!.board;
    if (u) cutNotches(u, parentBoard.parts);
    // The parent's silkscreen outlines the deck's footprint, as a carrier prints a module's.
    const [px, py] = d.on < 0 ? [0, 0] : [standing[d.on].x, standing[d.on].y];
    const foot = deckOutline(d, -FOOT_OUT).map((v, i) => v + (i % 2 ? d.y - py : d.x - px));
    parentBoard.silk.push([...foot, foot[0], foot[1]]);
    const own = stackOn(level)!;
    const deckSet = skeletons[k].set;
    const keep = underKeep(d.hw, d.hh, own.under, outlineKeep(d, EDGE_CLEAR));
    const ring = deckOutline(d);
    const shaped = d.shape === 'rect' ? undefined : { outline: ring, inner: deckOutline(d, SILK_EDGE) };
    const deckCam = cam.deck(d.x, d.y, d.z);
    const field = steer.fieldOn?.(deckCam, deckSet, [d.hw, d.hh]);
    // What its function builds it round, then the pins dropped where it shows.
    const pins = [...anchors(d, deckSet, [parentOf(d).x, parentOf(d).y]), ...(steer.dropped ?? []).filter((p) => moved.get(p.id) === level).map((p) => pinOnDeck(p, cam, d))];
    const blocks = steer.blocks.filter((b) => moved.get(b.id) === level).map((b) => {
      const [x, y] = onDeck(cam, d, b.x, b.y);
      return { ...b, x, y };
    });
    laid.push(layBoard(deckCam, boardTarget(target, cover!, level), deckSet, () => {}, undefined, [d.hw, d.hh], false, { field, cutoffs: steer.cutoffs, pins, blocks, keep, shaped, thickness: d.thickness, name: deckName(deckSet, d) }, false, own, []));
    stacks.push(own);
    out.push({ ...skeletons[k], board: laid[level]!.board, ...(field ? { field } : {}) });
  });
  // What became of the pins that moved onto a deck, with the main board's own.
  if (moved.size) {
    const outcomes = (main.board.pins ??= {});
    for (const [id, level] of moved) outcomes[id] = laid[level]?.board.pins?.[id] ?? false;
  }
  // What the ground under each deck turned away, for its card.
  for (const st of stacks) for (const u of st?.under ?? []) if (u.refused.size) u.deck.report.refused = [...u.refused].sort();
  main.board.decks = sites.length ? out : undefined;
  if (sites.length) main.board.stack = sites.map((d) => ({ id: d.id, report: d.report, spec: editableSpec(d, sites, frame) }));
  tuneStack(laid.filter((b): b is Laid => !!b), target, note);
  return main.board;
}

/** How far a shaped deck's parts and traces keep in from its outline, mm, as from a board's edge. */
const EDGE_CLEAR = 0.8;
/** How far outside a deck its outline on its parent's silkscreen runs, mm. */
const FOOT_OUT = 0.4;

/** The name a deck letters: the board's, then its function's short name; a general deck letters none. */
function deckName(set: Settings, d: DeckSite): string {
  const short = ROLES[d.role].short;
  return short ? `${boardName(set)} ${short}` : '';
}

/** A deck with nothing on it yet: its outline and its posts' holes, for drawings measured before it is laid out. */
function bareDeck(d: DeckSite): Board {
  const outline = deckOutline(d);
  const plan: Plan = { x0: -d.hw, y0: -d.hh, cell: 2 * Math.max(d.hw, d.hh), W: 1, H: 1, zone: new Uint8Array(1), fill: new Float32Array(1), weight: new Float32Array(1), tone: new Float32Array(1).fill(1), pour: new Float32Array(1) };
  return { hw: d.hw, hh: d.hh, r: d.r, thickness: d.thickness, edge: true, outline, plan, parts: [], pads: [], traces: [], vias: [], holes: d.posts.map(([x, y]) => ({ x: x - d.x, y: y - d.y, r: 1.6, ring: 3 })), fiducials: [], pour: [], silk: [], text: [] };
}

/**
 * Draw the whole stack, see where it misses the picture, and pour each board's copper closer or
 * sparser to match, as many times as the boards ask.
 */
function tuneStack(boards: Laid[], target: Target, note: (text: string) => void): void {
  const main = boards[0];
  const passes = Math.max(...boards.map((b) => b.passes));
  for (let i = 0; i < passes; i++) {
    note(`Matching the image, ${i + 1} of ${passes}`);
    const drawing = render({ set: main.quiet, cam: main.cam, target, board: main.board, masks: { board: main.field } });
    const drawn = drawnTone(drawing.pens, target, main.quiet);
    for (const b of boards) {
      if (i >= b.passes) continue;
      retune(b.board.plan, b.cam, target, drawn, b.set, b.field);
      if (b.circuits) finishPour(b.board);
    }
  }
}

/** One board laid out from the part of the target that shows it: planned, placed, routed and lettered. */
function layBoard(cam: Camera, target: Target, set: Settings, note: (text: string) => void, force: ((plan: Plan) => void) | undefined, size: [number, number], circuits: boolean, steer: Steer, reportLinks: boolean, stack: PlaceStack | undefined, decks: Deck[]): Laid {
  const [hw, hh] = size;
  const field = steer.field;
  const r = set.boardEdge ? Math.min(set.cornerRadius, hw * 0.3, hh * 0.3) : 0;
  note('Planning the blocks');
  const plan = planBoard(hw, hh, cam, target, set, circuits, field);
  force?.(plan);
  if (stack?.under.length) underDecks(plan, stack.under);
  const art = steer.motifMap
    ? autoMotif(set, { map: steer.motifMap, cam, size, plan, field, target, cutoffs: steer.cutoffs, pins: steer.pins, decks, svg: steer.art })
    : steer.art;
  const keep = steer.keep ?? (stack ? underKeep(hw, hh, stack.under, art?.keep) : art?.keep);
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
  const base = { hw, hh, r, thickness: steer.thickness ?? THICKNESS, edge: set.boardEdge, outline: steer.shaped?.outline ?? boardOutline(hw, hh, r), ...(steer.shaped ? { inner: steer.shaped.inner } : {}), plan, art, ...(decks.length ? { decks } : {}) };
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
    const placed = place(hw, hh, plan, set, set.boardEdge, guidance, field, steer.pins, outcomes, keep, tuneParts, flow, stack);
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
      keep,
      reportLinks,
      paperClear
    );
    if (routed.routingReport && bankReport) routed.routingReport.banks = bankReport;
    if (routed.routingReport && stripTurns) routed.routingReport.stripTurns = stripTurns;
    const designate = field?.varies('designators') ? (x: number, y: number) => field.on('designators', x, y) : set.designators;
    const board = { ...base, ...placed, ...routed };
    return { ...board, pour: [], ...silkscreen(board, cam, steer.name ?? boardName(set), set.seed, designate) };
  };

  note('Placing and routing');
  const board = populate();
  if (circuits) finishPour(board);
  // Tuning draws it, sees where it misses the image, and pours copper closer or sparser to match.
  const poured = field ? field.peak('pour') >= 0.5 : set.pour;
  const passes = force || likeness <= 0 || !poured ? 0 : TUNE_PASSES;
  board.pins = outcomes;
  return { board, cam, set, field, quiet, passes, circuits };
}

/**
 * Blocks that can't stand under a deck give way to the nearest that can: no power block under any
 * deck, and no processor block where its gap is under 6 mm. A block a mask or pin asked for there
 * loses to the deck, and the deck's report counts it.
 */
function underDecks(plan: Plan, under: readonly Under[]): void {
  for (let k = 0; k < plan.W * plan.H; k++) {
    const z = plan.zone[k];
    if (z !== POWER && z !== CORE) continue;
    const x = plan.x0 + ((k % plan.W) + 0.5) * plan.cell, y = plan.y0 + (Math.floor(k / plan.W) + 0.5) * plan.cell;
    const u = under.find((u) => x >= u.x0 && x <= u.x1 && y >= u.y0 && y <= u.y1 && (z === POWER || u.gap < 6));
    if (!u) continue;
    plan.zone[k] = z === POWER ? PASSIVES : LOGIC;
    if ((plan.asked?.[k] ?? -1) === z) u.deck.report.blocks = (u.deck.report.blocks ?? 0) + 1;
  }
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
    const best = partUnder(parts, pin.x, pin.y);
    outcomes[pin.id] = best >= 0;
    if (best < 0) continue;
    const p = parts[best];
    const seed = pin.seed ?? 1;
    p.seed = Math.floor(hash(seed, SEED_PIN) * 1e9);
    p.own = true;
  }
}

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
