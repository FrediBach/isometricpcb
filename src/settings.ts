import type { MotifId } from './art-library';
import type { ImageMask } from './image-masks';
import type { ImagePin } from './image-pins';
import type { ExoticTypeId, PartTypeId } from './part-types';
import type { PartRule } from './part-rules';
import { PALETTES, REFERENCE_PENS } from './palettes';
import type { DeckRole, DeckSpec, LinkKind } from './stack';

/** A generated picture and caption. Manual placement uses the same units as an imported SVG. */
export type MotifSettings = {
  mode: 'off' | 'auto' | 'manual';
  id: MotifId;
  variation: number;
  /** An empty message leaves the motif's own caption in place. */
  message: string;
  x: number;
  y: number;
  size: number;
  turn: number;
  layer: 'silk' | 'copper';
  line: number;
};

export type Settings = {
  /** Content id of the stored image (see `src/app/image-store.ts`); empty for none. */
  image: string;
  /** Name of the image, from its file name: the board's name unless one is given. */
  imageName: string;
  /** Who made the drawing, for the imprint in the margin. */
  imageCreator: string;
  /** Fill crops the image to the drawing area; Fit shows all of it, with free board beside it. */
  imageFit: 'fill' | 'fit';
  /** Middle of the crop in Fill, as fractions of the image's width and height. */
  imageFocus: [number, number];
  /** Brightness, -1 to 1, as a shift of the tone curve. */
  imageLight: number;
  /** Contrast round the middle tone, 0.5 to 2. */
  imageContrast: number;
  /** How much colour counts against tone, 0 to 1. At 0 only lightness is matched. */
  imageColour: number;
  /** How much tone changes the spacing of package, pour and shadow hatching. */
  imageHatching: number;
  /** Keep transparent areas and any selected highlights free of ink. */
  imagePreserveSpace: boolean;
  /** Adjusted tone at which paper is reserved. One selects transparency alone. */
  imageHighlight: number;
  /** How far the image may bend the rules that keep the board plausible, 0 to 1. */
  likeness: number;
  /** Shapes on the picture that ask for a block, change settings there or tint the picture (`src/image-masks.ts`). */
  imageMasks: ImageMask[];
  /** Things pinned to the picture that the board is laid out round (`src/image-pins.ts`). */
  imagePins: ImagePin[];

  /** Content id of the stored SVG laid on the board as art (see `src/app/art-store.ts`); empty for none. */
  art: string;
  /** Name of the artwork, from its file name. */
  artName: string;
  /** Which layer the artwork is drawn on: copper, or silkscreen ink. */
  artLayer: 'copper' | 'silk';
  /** Middle of the artwork, as fractions of the picture's width and height. */
  artX: number;
  artY: number;
  /** The artwork's longer side, as a share of the shorter side of the picture that shows. */
  artSize: number;
  /** How far the artwork is turned, degrees anticlockwise. */
  artTurn: number;
  /** Stroke widths as a share of the SVG's own. */
  artLine: number;
  /** Hatch the artwork's filled shapes closely, as solid copper or ink; off, only their outlines. */
  artFill: boolean;
  /** Optional generated board art, independent of the imported SVG. */
  motif: MotifSettings;

  /** Text on the board's silkscreen; empty uses the image's name. */
  boardName: string;
  /** Where the title and revision are lettered. Hidden also omits the name in the margin. */
  titleMode: 'auto' | 'manual' | 'hidden';
  /** Manual centre as fractions of the board from its left and far edges. */
  titleX: number;
  titleY: number;
  /** Manual title cap height in board millimetres. */
  titleHeight: number;
  /** Sheet millimetres per board millimetre. */
  zoom: number;
  /** Turn of the board on the sheet, degrees: 0 shows its long edge square to the viewer. */
  bearing: number;
  /** Camera elevation above the board, in degrees. */
  tilt: number;
  /** How tall parts stand, as a share of their real height. */
  heightScale: number;
  /** Show the whole board with its edges; off, the board runs past the drawing area on every side. */
  boardEdge: boolean;
  /** Radius of the board's corners, mm. */
  cornerRadius: number;
  /** From surface-mount parts (0) to through-hole parts in the manner of older boards (1). */
  era: number;
  /** How closely parts are packed, from sparse (−1) to dense (1). */
  density: number;
  /** Relative placement weights for footprints under 4 mm, under 9 mm and larger. */
  smallParts: number;
  mediumParts: number;
  largeParts: number;
  /** Types of component left off the board (`src/part-types.ts`). */
  partsOff: PartTypeId[];
  /** Exotic types of component put on the board, all off unless named (`src/part-types.ts`). */
  exotics: ExoticTypeId[];
  /** Rules for types of component: how likely they are and the sizes they come in (`src/part-rules.ts`). */
  partRules: PartRule[];
  /** How much is wired up, 0 to 12: 1 routes about as much as a real board shows on top. */
  routing: number;
  /** How strongly lines in the image steer buses and long traces, 0 to 1. */
  contours: number;
  /** Share of chips and connectors that send a bus out of a side, spreading to the parts round it, 0 to 1. */
  buses: number;
  /** How traces turn: 45° corners, with any square corner mitred, or arcs as on hand-taped boards. */
  traceCorners: 'angled' | 'curved';
  /** Trace widths as a share of the usual 0.2 mm signal and 0.5 mm supply widths, 0.5 to 2. */
  traceWidth: number;
  /** How strongly traces run alongside one another in channels rather than each its own way, 0 to 1. */
  bundling: number;
  /** Share of buses between chips whose shorter lines meander to match the longest, 0 to 1. */
  meanders: number;
  /** Tapered copper where traces meet pads and vias. */
  teardrops: boolean;
  /** Size of the functional blocks the board is zoned into, 0.5 to 2. */
  blockSize: number;
  /**
   * How much more or less of each block the plan gives the board than the picture alone asks for,
   * −1 (none) to 1 (much more), 0 leaving it to the picture: bare board, pour, routing, passives,
   * logic, processor and power (`ZONES`).
   */
  mixBare: number;
  mixPour: number;
  mixTraces: number;
  mixPassives: number;
  mixLogic: number;
  mixCore: number;
  mixPower: number;
  /** Which way rows of parts run: one turn per block or board (−1), a mix (0), or along the picture's lines (1). */
  alignment: number;
  /** Share of blocks that repeat one part in a regular array, as banks of memory or resistor arrays, 0 to 1. */
  repetition: number;
  /** Row pitch and clearance between parts, from phone-tight (0.7) to hobby-board airy (1.5). */
  spacing: number;
  /** How through-hole parts gather: one part at a time (0) to whole sections at once (1). */
  techGroups: number;
  /** How many connectors the board carries, 0 to 2: 1 is as many as a busy edge usually has. */
  connectors: number;
  /** The drawing's edges, as seen on the sheet, that connectors may stand on. */
  connectorEdges: EdgeSide[];
  /** How strongly part size shades the picture: the bigger and darker-topped the darker it is, 0 to 1. */
  sizeTone: number;
  /**
   * How many legal spots a part's search weighs before it takes the best, by the tone it adds, how it
   * lines up with its neighbours, how near it stands to the part it serves and how little its raised
   * body hides: 0 takes the first spot that fits, 1 weighs the most.
   */
  care: number;
  /** Share of the sites that can hold one that take a sub-circuit placed and wired as one unit, 0 to 1. */
  subCircuits: number;
  /** Smaller boards standing on the main board: none, as many as the picture suggests, or exactly `decks` (`src/stack.ts`). */
  stacking: 'off' | 'auto' | 'custom';
  /** Auto: the most decks, 1 to 4. */
  stackMost: number;
  /** Auto: each deck on the last, all on the main board, or each its own way. */
  stackArrange: 'tower' | 'side' | 'either';
  /** Auto: a deck's length and width as a share of its parent's, 0.2 to 1, before its function and the picture move it. */
  stackSize: number;
  /** Auto: what decks may be for. */
  stackRoles: DeckRole[];
  /** Auto: how decks are joined; auto takes each function's usual link. */
  stackLink: LinkKind | 'auto';
  /** Auto: the gap under each deck, mm; 0 takes each link's usual. */
  stackGap: number;
  /** Custom: the decks, lowest first. */
  decks: DeckSpec[];
  /** Ground pour: hatched copper with clearance round everything else. */
  pour: boolean;
  /** How the pour's planes are drawn, from organic outlines (0) to only 45° and 90° edges in simple shapes (1). */
  pourForm: number;
  /** Radius the pour's corners are rounded to, mm on paper; 0 leaves them sharp. */
  pourRound: number;
  /** Smallest pour plane, mm² on paper: smaller ones are left out, and islands the copper cuts off a plane smaller than about a quarter of it. */
  pourLeast: number;
  /** Largest pour plane, mm² on paper: larger ones are split. `POUR_UNLIMITED` or more leaves them whole. */
  pourMost: number;
  /** Silkscreen outlines, pin-one marks and the board's lettering. */
  silkscreen: boolean;
  /** Reference designators (R12, C3, U1) beside parts. */
  designators: boolean;
  /** Finned heat sinks on hot chips and regulators. */
  heatsinks: boolean;
  /** Mounting holes in the corners and fiducials. */
  mountingHoles: boolean;
  /** Leads, pins and legs on packages. */
  leads: boolean;
  /** Hatching on dark package tops, and lettering on the larger chips. */
  topHatch: boolean;
  /** How finely things are drawn: hatch and texture spacing, and how small a thing can be before it is left out. 1 is normal. */
  detail: number;
  /** Hand-drawn stroke irregularity, from precise (0) to loose (1). */
  humanize: number;

  sheet: SheetId;
  landscape: boolean;
  margin: number;
  frame: boolean;
  /** Title, board size, scale and imprint in the margin. */
  marginalia: boolean;
  /** Sheets across and down that the drawing is split over, each printed on its own and hung side by side; 1 × 1 is one sheet. */
  panelCols: number;
  panelRows: number;
  /** Space between neighbouring sheets as they hang, mm: frames and the wall between them. */
  panelGap: number;
  /**
   * How several sheets share the drawing: `tiles` splits one drawing over a grid of sheets,
   * `views` draws the same board once per sheet, each with its own centre and zoom (`views`).
   */
  panelMode: PanelMode;
  /** The sheets in `views` mode, in a row from the left. */
  views: SheetView[];

  shadows: boolean;
  /** Where the light comes from, relative to the view, in degrees clockwise from straight up the sheet. */
  sunAngle: number;
  sunHeight: number;
  shadeWalls: boolean;

  pens: [string, string, string, string, string];
  /** Use the optional feature-to-pen overrides. */
  customLayerPens: boolean;
  layerPens: Partial<Record<LayerId, number>>;
  /** Paper colour for preview and SVG presentation, without a plotted fill. */
  customBackground: boolean;
  background: string;
  penWidth: number;
  mono: boolean;
  speed: number;

  seed: number;
};

/** The sides of the drawing, as seen on the sheet: the far edge is the top. */
export type EdgeSide = 'far' | 'right' | 'near' | 'left';
export const EDGE_SIDES: readonly EdgeSide[] = ['far', 'right', 'near', 'left'];

/** The block-mix settings, in the order of the zones they bias (`ZONES` in `src/board.ts`). */
export const MIX_KEYS = ['mixBare', 'mixPour', 'mixTraces', 'mixPassives', 'mixLogic', 'mixCore', 'mixPower'] as const;
export type MixKey = (typeof MIX_KEYS)[number];

export type SheetId = 'a4' | 'a3' | 'a2' | 'letter' | 'tabloid' | 'square' | 'axidraw';

/** Landscape dimensions in millimetres. */
export const SHEETS: Record<SheetId, { label: string; size: [number, number] }> = {
  a4: { label: 'A4', size: [297, 210] },
  a3: { label: 'A3', size: [420, 297] },
  a2: { label: 'A2', size: [594, 420] },
  letter: { label: 'US Letter', size: [279.4, 215.9] },
  tabloid: { label: 'Tabloid', size: [431.8, 279.4] },
  square: { label: 'Square 30 cm', size: [300, 300] },
  axidraw: { label: 'AxiDraw V3 area', size: [300, 218] },
};

/** How several sheets share the drawing (see `Settings.panelMode`). */
export type PanelMode = 'tiles' | 'views';

/**
 * One sheet in `views` mode: the point of the 1× drawing it centres on, as fractions of the
 * drawing area from its left and top, and how much closer it looks than the Zoom setting.
 */
export type SheetView = { x: number; y: number; zoom: number };

export function sheetSize(s: Pick<Settings, 'sheet' | 'landscape'>): [number, number] {
  const [w, h] = SHEETS[s.sheet].size;
  return s.landscape ? [w, h] : [h, w];
}

/** Short names for the pens, by what each one draws. */
export const PEN_NAMES = ['Shadows', 'Copper', 'Silkscreen', 'Packages', 'Linework'] as const;
export const PEN_ROLES = ['Cast shadows and shaded sides', 'Traces, pads, vias and pour', 'Legend, outlines and designators', 'Dark package tops and markings', 'Board and part outlines'] as const;
export const SHADOWS = 0;
export const COPPER = 1;
export const SILK = 2;
export const TOPS = 3;
export const LINEWORK = 4;
export const PEN_COUNT = PEN_NAMES.length;

/**
 * Fixed settings the goldens, the unit tests and the calibration lab start from, and the pens and
 * sun the layout measures tone with. They stay put when the app's defaults change.
 */
/** Largest pour plane, mm² on paper, at which planes are no longer split. */
export const POUR_UNLIMITED = 100000;

export const REFERENCE_SETTINGS: Settings = {
  image: '',
  imageName: '',
  imageCreator: '',
  imageFit: 'fill',
  imageFocus: [0.5, 0.5],
  imageLight: 0,
  imageContrast: 1,
  imageColour: 0.7,
  imageHatching: 0.5,
  imagePreserveSpace: false,
  imageHighlight: 1,
  likeness: 0.6,
  imageMasks: [],
  imagePins: [],

  art: '',
  artName: '',
  artLayer: 'copper',
  artX: 0.5,
  artY: 0.5,
  artSize: 0.4,
  artTurn: 0,
  artLine: 1,
  artFill: true,
  motif: { mode: 'off', id: 'smoke', variation: 0, message: '', x: 0.5, y: 0.5, size: 0.22, turn: 0, layer: 'silk', line: 1 },

  boardName: '',
  titleMode: 'auto',
  titleX: 0.5,
  titleY: 0.5,
  titleHeight: 3,
  zoom: 2,
  bearing: 30,
  tilt: 45,
  heightScale: 1,
  boardEdge: true,
  cornerRadius: 3,
  era: 0,
  density: 0,
  smallParts: 1,
  mediumParts: 1,
  largeParts: 1,
  partsOff: [],
  exotics: [],
  partRules: [],
  routing: 1,
  contours: 0.5,
  buses: 0.65,
  traceCorners: 'angled',
  traceWidth: 1,
  bundling: 0.5,
  meanders: 0,
  teardrops: false,
  blockSize: 1,
  mixBare: 0,
  mixPour: 0,
  mixTraces: 0,
  mixPassives: 0,
  mixLogic: 0,
  mixCore: 0,
  mixPower: 0,
  alignment: 0,
  repetition: 0,
  spacing: 1,
  techGroups: 0,
  connectors: 1,
  connectorEdges: [...EDGE_SIDES],
  sizeTone: 0,
  care: 0,
  subCircuits: 0,
  stacking: 'off',
  stackMost: 2,
  stackArrange: 'either',
  stackSize: 0.5,
  stackRoles: ['general', 'processor', 'radio', 'panel', 'power', 'connectors', 'sensors', 'memory'],
  stackLink: 'auto',
  stackGap: 0,
  decks: [],
  pour: true,
  pourForm: 0.5,
  pourRound: 0,
  pourLeast: 27.5,
  pourMost: POUR_UNLIMITED,
  silkscreen: true,
  designators: true,
  heatsinks: true,
  mountingHoles: true,
  leads: true,
  topHatch: true,
  detail: 1,
  humanize: 0,

  sheet: 'a3',
  landscape: true,
  margin: 20,
  frame: true,
  marginalia: true,
  panelCols: 1,
  panelRows: 1,
  panelGap: 40,
  panelMode: 'tiles',
  views: [{ x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5, zoom: 2 }, { x: 0.5, y: 0.5, zoom: 4 }],

  shadows: true,
  sunAngle: 315,
  sunHeight: 42,
  shadeWalls: true,

  pens: [...REFERENCE_PENS],
  customLayerPens: false,
  layerPens: {},
  customBackground: false,
  background: '#f2f1eb',
  penWidth: 0.35,
  mono: false,
  speed: 40,

  seed: 1,
};

/** What a new drawing starts from, and what Reset to defaults returns to. */
export const DEFAULT_SETTINGS: Settings = {
  ...REFERENCE_SETTINGS,
  imageLight: 0.4,
  imageContrast: 1.7,
  imageHatching: 0.15,
  likeness: 0.14,
  artX: 0.3525,
  artY: 0.3829,
  artSize: 0.18,
  artFill: false,
  zoom: 1,
  bearing: 180,
  tilt: 70,
  heightScale: 0.75,
  boardEdge: false,
  era: 0.34,
  density: 1,
  smallParts: 2,
  mediumParts: 2,
  largeParts: 0.7,
  routing: 12,
  contours: 1,
  buses: 1,
  traceWidth: 2,
  bundling: 1,
  blockSize: 1.68,
  pour: false,
  detail: 0.95,
  humanize: 0.19,
  sunAngle: 57,
  sunHeight: 56,
  pens: [...(PALETTES.find((p) => p.name === 'Newsprint') ?? PALETTES[0]).pens],
};

/** Sheet millimetres per board millimetre. */
export function mmPerUnit(s: Pick<Settings, 'zoom'>): number {
  return s.zoom;
}

/** Drawable features that can override their usual pen. */
export const LAYERS = {
  board: 'Board edge and holes', parts: 'Part bodies', leads: 'Leads and pins', tops: 'Package tops',
  heatsinks: 'Heat sinks', connectors: 'Connectors', traces: 'Traces', pads: 'Pads and vias', pour: 'Ground pour',
  silkscreen: 'Silkscreen', designators: 'Designators', artwork: 'Board art', shadows: 'Shadows', shadeWalls: 'Shaded sides', margin: 'Frame and margin notes',
} as const;
export type LayerId = keyof typeof LAYERS;

/** Resolve an optional feature override, preserving its original pen by default. */
export function layerPen(set: Settings, layer: LayerId, pen: number): number {
  return set.customLayerPens ? (set.layerPens[layer] ?? pen) : pen;
}

/** The direction the light comes from, in board degrees clockwise from the board's +y axis. */
export function sunBearing(set: Pick<Settings, 'bearing' | 'sunAngle'>): number {
  return ((set.bearing + set.sunAngle) % 360 + 360) % 360;
}

/** The board's name as lettered on it. */
export function boardName(set: Pick<Settings, 'boardName' | 'imageName'>): string {
  return (set.boardName.trim() || set.imageName.trim() || 'Board').slice(0, 40);
}
