/**
 * Stacked boards: smaller boards, called decks, standing on the main board or on each other, each
 * laid out as a board of its own in its own frame and drawn through a camera moved to where it
 * stands (`Camera.deck()`). This module says where each deck stands, how it is joined to the board
 * under it, which board shows where on the sheet, and what may stand under a deck. See
 * docs/stacking-plan.md.
 */
import { boardOutline, cellAt, THICKNESS, ZONES, type Board, type Plan, type Zone } from './board';
import { Camera } from './camera';
import { scan } from './raster';
import { circle } from './solid';
import { ArtKeep } from './art';
import type { Target } from './image-read';
import type { Grid } from './image-tone';
import { MASK_KEYS, MASK_RANGE, isSwitch, type MaskField, type MaskKey } from './image-masks';
import { PART_TYPE_IDS, partType, validExoticTypes, validPartTypes, type ExoticTypeId, type PartTypeId } from './part-types';
import { neutralRule, validRules, type ComponentTypeId, type PartRule, type PartSpec } from './part-rules';
import { edgePoint, PIN_KINDS, SEED_MAX, type PlacedPin } from './image-pins';
import { footprint } from './footprints';
import { hash } from './rng';
import { REFERENCE_SETTINGS, sunBearing, type EdgeSide, type Settings } from './settings';

/** Salts, each for one kind of decision: Auto's count, functions and sites; where and how a link runs; each deck's own seed; the posts' looks. */
export const DECK_SALT = 7451, LINK_SALT = 7457, DECK_SEED_SALT = 7459, POST_SALT = 7487;

/** What a deck is for: it decides what the deck carries and where it stands. */
export const DECK_ROLES = ['general', 'processor', 'radio', 'panel', 'power', 'connectors', 'sensors', 'memory'] as const;
export type DeckRole = (typeof DECK_ROLES)[number];

/** How a deck is joined to the board it stands on. */
export const LINK_KINDS = ['headers', 'stacking', 'mezzanine', 'castellated', 'card'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** The shapes a deck's outline takes. */
export const DECK_SHAPES = ['rect', 'chamfer', 'round', 'card', 'notched'] as const;
export type DeckShape = (typeof DECK_SHAPES)[number];

/** Each link's usual gap, the clear height under the deck, real mm. */
export const LINK_GAP: Record<LinkKind, number> = { headers: 11, stacking: 11, mezzanine: 3, castellated: 0, card: 2.5 };
/** The board thicknesses a deck comes in, mm. */
export const DECK_THICKNESS = [1.6, 1.0, 0.8] as const;
/** Most decks a drawing keeps, and most standing one on another, so the stack stays on the sheet. */
export const DECKS_MAX = 4, TOWER_MAX = 3;
/** The widest gap a deck stands at, mm. */
export const GAP_MAX = 25;
/** How far a deck keeps in from its parent's edge, and from the other decks on its parent, mm. */
export const DECK_INSET = 1, DECK_APART = 3;
/** How far in from its parent's edge a deck keeps whose link reaches out past it, mm. */
const EDGE_LINK_INSET = 2.5;
/** The smallest half size a deck takes, mm. */
const DECK_LEAST = 8;
/** How far a post stands in from a deck's corner, mm, and the ground round it its holes keep clear. */
export const POST_IN = 3.5, POST_KEEP = 3.6;
/** How far a header link runs in from the deck's edge, mm. */
const LINK_IN = 1.5;
/** The parts' grid, mm. */
const GRID = 1.27;
/** A card deck's width, mm, and its notch's radius. */
export const CARD_WIDTH = 22, CARD_NOTCH = 1.75;

/** What a deck's function sets: what it carries, how it is joined, its size and where it stands. */
export type RoleSpec = {
  label: string;
  /** The short name lettered after the board's name, or '' for none. */
  short: string;
  /** Settings over the drawing's, as a board type's. */
  set: Partial<Settings>;
  /** Types of component it carries; null, what the drawing carries. */
  parts: PartTypeId[] | null;
  /** Exotic types it carries when the drawing has them switched on; null, the drawing's. */
  exotics: ExoticTypeId[] | null;
  link: LinkKind;
  /** Its usual gap where it differs from its link's, mm. */
  gap?: number;
  /** Its length and width as shares of its parent's: least and most. */
  size: [number, number];
  /** The least and most its length runs to, real mm, as such boards are made. */
  mm: [number, number];
  /** Its length over its width, where its function gives it one. */
  aspect?: number;
  /** Where it stands on its parent: the middle, an edge, a corner, over the processor block, or beside it. */
  stands: 'middle' | 'edge' | 'corner' | 'core' | 'beside';
  /** Types of component it takes from the boards under it. */
  takes: ComponentTypeId[];
  /** Blocks it takes from the boards under it. */
  takesBlocks: ('mixCore' | 'mixPower')[];
  /** Whether decks may stand on it. */
  carries: boolean;
  /** How well each block of the ground it covers suits it, −1 to 1. */
  likes: Partial<Record<Zone, number>>;
  /** Its link has one row of pins rather than two. */
  single?: boolean;
  /** How likely Auto draws it, against 1. */
  weight: number;
};

const NO_HEAVY = { mixPower: -1, mixCore: -1 } as const;

/** The functions, each as `RoleSpec` says. */
export const ROLES: Record<DeckRole, RoleSpec> = {
  general: {
    label: 'General', short: '', set: {}, parts: null, exotics: null, link: 'headers', size: [0.6, 1], mm: [30, 250], stands: 'middle',
    takes: [], takesBlocks: [], carries: true, likes: { logic: 0.4, passives: 0.4, pour: 0.3, traces: 0.3, core: 0.2 }, weight: 1,
  },
  processor: {
    label: 'Processor module', short: 'CPU',
    set: { mixCore: 0.8, mixPassives: 0.6, mixPour: 0.4, mixLogic: 0.2, mixPower: -1, mixBare: -0.6, era: 0, techGroups: 0, connectors: 0, spacing: 0.8, sizeTone: 0.3 },
    parts: ['resistors', 'capacitors', 'inductors', 'chips', 'crystals', 'transistors', 'diodes', 'testPoints'], exotics: [],
    link: 'mezzanine', size: [0.3, 0.5], mm: [25, 70], stands: 'core', takes: [], takesBlocks: ['mixCore'], carries: false,
    likes: { core: 1, logic: 0.6, pour: 0.3, passives: 0.2, bare: -0.6 }, weight: 1.2,
  },
  radio: {
    label: 'Radio', short: 'RF',
    set: { mixPour: 0.6, mixPassives: 0.4, mixBare: 0.3, mixLogic: -0.6, ...NO_HEAVY, era: 0, connectors: 0 },
    parts: ['resistors', 'capacitors', 'inductors', 'crystals', 'chips', 'modules'], exotics: [],
    link: 'castellated', size: [0.15, 0.3], mm: [14, 36], aspect: 1.5, stands: 'edge', takes: ['modules'], takesBlocks: [], carries: false,
    likes: { pour: 0.6, bare: 0.4, passives: 0.3, power: -0.4 }, weight: 1,
  },
  panel: {
    label: 'Front panel', short: 'PANEL',
    set: { mixLogic: 0.2, mixPassives: 0.3, mixBare: 0.2, ...NO_HEAVY, connectors: 0, repetition: 0.5, alignment: -0.6 },
    parts: ['displays', 'leds', 'switches', 'knobs', 'resistors', 'capacitors', 'chips', 'transistors', 'diodes'],
    exotics: ['nixies', 'vfds', 'dekatrons', 'filamentLamps', 'movingMeters', 'flipDots', 'magicEyes', 'speakers', 'vibrationMotors', 'opticalEncoders'],
    link: 'headers', gap: 14, size: [0.7, 1], mm: [50, 220], stands: 'middle', takes: ['switches', 'knobs', 'displays', 'leds'], takesBlocks: [], carries: false,
    likes: { passives: 0.5, logic: 0.4, bare: 0.3, traces: 0.2, core: -0.3 }, weight: 0.8,
  },
  power: {
    label: 'Power', short: 'PSU',
    set: { mixPower: 1, mixPour: 0.5, mixLogic: -0.6, mixCore: -1, sizeTone: 0.7, connectors: 0.8 },
    parts: ['power', 'inductors', 'capacitors', 'diodes', 'resistors', 'transistors', 'connectors'], exotics: ['potCores', 'relays', 'fans', 'transformers'],
    link: 'headers', size: [0.3, 0.5], mm: [25, 80], stands: 'edge', takes: ['power'], takesBlocks: ['mixPower'], carries: false,
    likes: { power: 1, pour: 0.5, passives: 0.2, core: -0.4 }, weight: 1,
  },
  connectors: {
    label: 'Connectors', short: 'I/O',
    set: { connectors: 2, mixPassives: 0.4, mixTraces: 0.4, mixLogic: 0.1, ...NO_HEAVY },
    parts: ['connectors', 'headers', 'resistors', 'capacitors', 'diodes', 'chips'], exotics: [],
    link: 'headers', size: [0.25, 0.9], mm: [30, 120], aspect: 3, stands: 'edge', takes: ['connectors'], takesBlocks: [], carries: false,
    likes: { traces: 0.5, passives: 0.4, logic: 0.2, bare: 0.1 }, weight: 0.8,
  },
  sensors: {
    label: 'Sensors', short: 'SENSE',
    set: { mixPassives: 0.5, mixLogic: 0.2, mixBare: 0.3, ...NO_HEAVY, connectors: 0 },
    parts: ['sensors', 'resistors', 'capacitors', 'chips', 'leds'], exotics: ['humiditySensors', 'cameras', 'pirSensors', 'rangefinders', 'opticalEncoders'],
    link: 'headers', gap: 8.5, single: true, size: [0.15, 0.25], mm: [12, 40], stands: 'corner', takes: ['sensors'], takesBlocks: [], carries: false,
    likes: { bare: 0.5, passives: 0.4, pour: 0.2 }, weight: 0.8,
  },
  memory: {
    label: 'Memory', short: 'MEM',
    set: { mixLogic: 1, mixTraces: 0.4, mixPour: -0.3, ...NO_HEAVY, repetition: 1, alignment: -0.8, connectors: 0 },
    parts: ['chips', 'capacitors', 'resistors'], exotics: ['eproms'],
    link: 'card', gap: 3, size: [0.3, 0.6], mm: [30, 80], aspect: 2.5, stands: 'beside', takes: [], takesBlocks: [], carries: false,
    likes: { logic: 1, traces: 0.5, core: 0.2, power: -0.5 }, weight: 0.8,
  },
};

/** A deck as the user set it up. A field left null or 'auto' is chosen by the layout, as in Auto. */
export type DeckSpec = {
  /** Stable name for the interface; the drawing never reads it. */
  id: string;
  /** Left out of the drawing, with every deck standing on it, but kept. */
  off: boolean;
  /** The board it stands on: −1 the main board, else an earlier deck. */
  on: number;
  role: DeckRole | 'auto';
  shape: DeckShape;
  /** Corner radius, or the chamfer's size, mm. */
  corner: number;
  /** Length and width as shares of its parent's, 0.1–1. */
  size: [number, number] | null;
  /** Its middle as fractions of its parent from the left and far edges, as titleX and titleY. */
  at: [number, number] | null;
  /** Gap under it, mm. */
  gap: number | null;
  link: LinkKind | 'auto';
  /** Standoffs: the layout's choice, at its corners, or none, the link alone holding it. */
  posts: 'auto' | 'corners' | 'none';
  /** Board thickness, mm: 1.6, 1.0 or 0.8. */
  thickness: number;
  /** Types of component it carries, over its function's list. */
  parts: PartTypeId[] | null;
  exotics: ExoticTypeId[];
  /** Settings on it, over the drawing's and its function's, as a mask's values; and its rules and seed, as a mask's. */
  values: Partial<Record<MaskKey, number>>;
  rules?: PartRule[];
  seed?: number;
};

/** What became of a deck in the layout, for its card in the interface. */
export type DeckReport = {
  /** It found no room and was left out. */
  missing?: boolean;
  /** Its size or place was changed to keep it on its parent. */
  clamped?: boolean;
  /** Kinds of part its headroom or its rules turned away from the ground under it. */
  refused?: string[];
  /** Blocks asked for under it that lost to it. */
  blocks?: number;
};

/**
 * A part that joins a deck to the board under it, in the main board's frame: the link's half on one
 * board, whether it may reach over that board's edge as edge connectors do, and the deck it holds up there.
 */
export type LinkPart = PartSpec & { x: number; y: number; rot: 0 | 1 | 2 | 3; edge?: boolean; of?: DeckSite };

/** A board standing on another, as laid out. */
export type Deck = {
  /** The interface's name for it (`DeckSpec.id`). */
  id: string;
  /** The board in its own frame: centred on its own origin, its x and y along the main board's. */
  board: Board;
  /** The board it stands on: −1 the main board, else an earlier deck. */
  on: number;
  /** Its middle in the main board's frame, mm, and the height of its top face over the main board's, drawn mm. */
  x: number;
  y: number;
  z: number;
  /** Clear height between its parent's top face and its underside, real mm. */
  gap: number;
  role: DeckRole;
  link: LinkKind;
  /** Its standoffs, in the main board's frame. */
  posts: [number, number][];
  /** The link's halves, in the main board's frame: `lower` on its parent, `upper` on itself. */
  lower: LinkPart[];
  upper: LinkPart[];
  /** Bites cut from a notched deck round its parent's tall parts, in its own frame. */
  notches: Box[];
  /** The settings it was laid out with: the drawing's, its function's, then its own. */
  set: Settings;
  /** What became of it: clamped, no room found, parts left out or made smaller under it. */
  report: DeckReport;
  /** The settings masks vary over it, in its frame, when any do. */
  field?: MaskField;
};

/**
 * The drawing's camera and how high its stack of decks rises, drawn mm. With the board's edge in
 * view and decks standing on it, the drawing is lowered by half the stack's height, so the board
 * and its tower stand in the middle of the drawing area (`boardSize()` keeps the room for it).
 * The worker and the interface both take their camera from here, so they agree where the board is.
 */
export function mainCamera(set: Settings): { cam: Camera; rise: number } {
  const rise = stackRise(activeDecks(set), set);
  const cam = new Camera(set);
  return { cam: rise > 0 && set.boardEdge ? cam.lowered((rise * cam.ca * cam.s) / 2) : cam, rise };
}

/** A board of the stack as it is drawn: the main board or a deck, with its camera and settings. */
export type Level = { board: Board; cam: Camera; set: Settings; deck?: Deck };

/** Every board of a stack, lowest first: the main board, then its decks, each with its camera. */
export function levels(board: Board, cam: Camera, set: Settings): Level[] {
  const out: Level[] = [{ board, cam, set }];
  for (const d of board.decks ?? []) out.push({ board: d.board, cam: cam.deck(d.x, d.y, d.z), set, deck: d });
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** A length snapped to the parts' grid towards zero, so a deck snapped this way stays inside what it was kept in. */
// A little slack, so a place given as a share of its parent to four places, as links carry it, snaps where it stood.
const inward = (v: number) => Math.trunc(v / GRID + (v < 0 ? -0.02 : 0.02)) * GRID;

/** A new deck, as the panel adds one: a General deck on the main board, its size and place left to the layout. */
export function newDeck(decks: readonly DeckSpec[]): DeckSpec {
  let n = decks.length + 1;
  while (decks.some((d) => d.id === `d${n}`)) n++;
  return { id: `d${n}`, off: false, on: -1, role: 'general', shape: 'rect', corner: 2, size: null, at: null, gap: null, link: 'auto', posts: 'auto', thickness: THICKNESS, parts: null, exotics: [], values: {} };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const pair = (v: unknown, lo: number, hi: number): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? [clamp(v[0], lo, hi), clamp(v[1], lo, hi)] : null);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);

/**
 * Decks as a link or a stored drawing gives them, made safe: at most `DECKS_MAX`, each standing on
 * the main board or an earlier deck and no more than `TOWER_MAX` high; sizes 0.1–1, gaps 0–25 mm,
 * values clamped as a mask's.
 */
export function validDecks(raw: unknown): DeckSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: DeckSpec[] = [];
  const height: number[] = [];
  for (const r of raw.slice(0, DECKS_MAX)) {
    if (!r || typeof r !== 'object') continue;
    const d = r as Record<string, unknown>;
    const fresh = newDeck(out);
    let on = typeof d.on === 'number' && Number.isInteger(d.on) && d.on >= 0 && d.on < out.length ? d.on : -1;
    if (on >= 0 && height[on] >= TOWER_MAX) on = -1;
    const values: Partial<Record<MaskKey, number>> = {};
    if (d.values && typeof d.values === 'object')
      for (const [k, v] of Object.entries(d.values as Record<string, unknown>))
        if ((MASK_KEYS as readonly string[]).includes(k) && typeof v === 'number' && Number.isFinite(v)) values[k as MaskKey] = clamp(v, ...MASK_RANGE[k as MaskKey]);
    const rules = validRules(d.rules);
    const id = typeof d.id === 'string' && d.id && !out.some((o) => o.id === d.id) ? d.id.slice(0, 24) : fresh.id;
    out.push({
      id,
      off: d.off === true,
      on,
      role: d.role === 'auto' ? 'auto' : oneOf(d.role, DECK_ROLES, 'general'),
      shape: oneOf(d.shape, DECK_SHAPES, 'rect'),
      corner: num(d.corner, 0, 10, fresh.corner),
      size: pair(d.size, 0.1, 1),
      at: pair(d.at, 0, 1),
      gap: d.gap === null || d.gap === undefined ? null : num(d.gap, 0, GAP_MAX, LINK_GAP.headers),
      link: oneOf<LinkKind | 'auto'>(d.link, [...LINK_KINDS, 'auto'], 'auto'),
      posts: oneOf(d.posts, ['auto', 'corners', 'none'] as const, 'auto'),
      thickness: (DECK_THICKNESS as readonly number[]).includes(d.thickness as number) ? (d.thickness as number) : THICKNESS,
      parts: d.parts === null || d.parts === undefined ? null : validPartTypes(d.parts),
      exotics: validExoticTypes(d.exotics),
      values,
      ...(rules.length ? { rules } : {}),
      ...(typeof d.seed === 'number' && Number.isInteger(d.seed) && d.seed >= 1 ? { seed: Math.min(SEED_MAX, d.seed) } : {}),
    });
    height.push(on < 0 ? 1 : height[on] + 1);
  }
  return out;
}

/**
 * The decks that take part, lowest first: on, and not standing on one that is off, each `on` counting
 * among these. Stacking off gives none. Partial specs, as tests and labs give them, are filled in.
 */
export function activeDecks(set: Pick<Settings, 'stacking' | 'decks' | 'stackMost' | 'stackArrange' | 'stackRoles' | 'stackLink' | 'stackGap' | 'seed'>): DeckSpec[] {
  if (set.stacking === 'auto') return plannedDecks(set);
  if (set.stacking !== 'custom') return [];
  const keep: number[] = [];
  const out: DeckSpec[] = [];
  validDecks(set.decks).forEach((d, i) => {
    const parent = d.on < 0 ? -1 : keep[d.on];
    if (d.off || parent === undefined || (d.on >= 0 && parent < 0)) {
      keep[i] = -2;
      return;
    }
    keep[i] = out.length;
    out.push({ ...d, on: d.on < 0 ? -1 : parent });
  });
  return out;
}

/**
 * Auto's decks before the picture is read: as many as Most decks, each function drawn from
 * Functions by its weight (each once, but General and Sensors), each standing on the last that may
 * carry it (Tower), on the main board (Side by side), or either way from `DECK_SALT`. A front
 * panel goes to the top of its tower. Their sizes and places are left to the layout, which drops
 * a deck whose best site is poor, so the stack's height is known before the board is sized.
 */
export function plannedDecks(set: Pick<Settings, 'stackMost' | 'stackArrange' | 'stackRoles' | 'stackLink' | 'stackGap' | 'seed'>): DeckSpec[] {
  const pool = DECK_ROLES.filter((r) => set.stackRoles.includes(r));
  if (!pool.length) return [];
  const roles: DeckRole[] = [];
  const used = new Set<DeckRole>();
  const count = clamp(Math.round(set.stackMost), 1, DECKS_MAX);
  for (let i = 0; i < count; i++) {
    const open = pool.filter((r) => r === 'general' || r === 'sensors' || !used.has(r));
    if (!open.length) break;
    const total = open.reduce((s, r) => s + ROLES[r].weight, 0);
    let pick = hash(set.seed, i, DECK_SALT) * total;
    const role = open.find((r) => (pick -= ROLES[r].weight) < 0) ?? open[open.length - 1];
    roles.push(role);
    used.add(role);
  }
  // A tower stands on a deck that may carry others: General, where Functions allow it.
  if (set.stackArrange === 'tower' && roles.length > 1 && !ROLES[roles[0]].carries && pool.includes('general')) roles[0] = 'general';
  // What must be seen stands on top of its tower.
  roles.sort((a, b) => Number(a === 'panel') - Number(b === 'panel'));
  const out: DeckSpec[] = [];
  const height: number[] = [];
  roles.forEach((role, i) => {
    const d = newDeck(out);
    const tower = set.stackArrange === 'tower' || (set.stackArrange === 'either' && hash(set.seed, i, DECK_SALT + 1) < 0.5);
    let on = -1;
    if (tower) for (let j = out.length - 1; j >= 0; j--) if (ROLES[roleOf(out[j])].carries && height[j] < TOWER_MAX) { on = j; break; }
    const link = set.stackLink === 'auto' ? 'auto' : set.stackLink;
    out.push({ ...d, id: `auto${i + 1}`, role, on, link, gap: set.stackGap > 0 ? set.stackGap : null, shape: role === 'memory' ? 'card' : role === 'radio' ? 'chamfer' : 'rect' });
    height.push(on < 0 ? 1 : height[on] + 1);
  });
  return out;
}

/** A deck's function, General where it is left to the layout and nothing chose one. */
export const roleOf = (d: Pick<DeckSpec, 'role'>): DeckRole => (d.role === 'auto' ? 'general' : d.role);

/**
 * The link a deck is joined by: its own, or its function's usual; a deck on headers that carries
 * another takes stacking headers, so the deck above plugs into its sockets.
 */
export function linkOf(d: Pick<DeckSpec, 'link' | 'role'>, carries = false): LinkKind {
  if (d.link !== 'auto') return d.link;
  const usual = ROLES[roleOf(d)].link;
  return usual === 'headers' && carries ? 'stacking' : usual;
}

/** The gap under a deck, real mm: its own, or its function's or its link's usual. A castellated deck stands on its parent. */
export function gapOf(d: Pick<DeckSpec, 'gap' | 'link' | 'role'>): number {
  const link = linkOf(d);
  if (link === 'castellated') return 0;
  const role = ROLES[roleOf(d)];
  const usual = role.link === link && role.gap !== undefined ? role.gap : LINK_GAP[link];
  return d.gap === null ? usual : link === 'mezzanine' ? clamp(d.gap, 1.5, 5) : link === 'card' ? clamp(d.gap, 2, 4) : Math.max(1.5, d.gap);
}

/**
 * How high the tallest tower of decks rises over the main board's top face, drawn mm: each deck's
 * gap at Component height and its board's thickness, added up.
 */
export function stackRise(decks: readonly DeckSpec[], set: Pick<Settings, 'heightScale'>): number {
  const top: number[] = [];
  let most = 0;
  decks.forEach((d, i) => {
    top[i] = (d.on < 0 ? 0 : top[d.on]) + gapOf(d) * set.heightScale + d.thickness;
    most = Math.max(most, top[i]);
  });
  return most;
}

/** A rectangle in a board's frame: x0, y0, x1, y1. */
export type Box = [number, number, number, number];

/** A deck sited, before it is laid out: where it stands, its outline and what joins it to its parent. */
export type DeckSite = Omit<Deck, 'board' | 'set'> & {
  hw: number;
  hh: number;
  r: number;
  thickness: number;
  spec: DeckSpec;
  seed: number;
  shape: DeckShape;
  /** Which way its length runs: along the main board's x, or its y. */
  alongX: boolean;
  /** Which end of its length a card's notch is at: +1 or −1. */
  end: 1 | -1;
  /** Whether its posts go through it; a card's one post stands in its notch instead. */
  postHoles: boolean;
  /** How well its site suits it, where the layout chose the site. */
  score?: number;
};

/** What choosing a site reads: the main camera, the target, the main board's provisional plan, the ground pins and art keep, in the main board's frame. */
export type SiteContext = { cam: Camera; target: Target; plan: Plan; hs: number; kept?: (x0: number, y0: number, x1: number, y1: number) => boolean };

/**
 * The main board as decks are sited on it: the whole board when its edge is in view; past the
 * edge, the part of it the drawing area shows, as half sizes round its middle, so a deck's share
 * is of what shows.
 */
export function siteFrame(cam: Camera, set: Pick<Settings, 'boardEdge'>, [hw, hh]: [number, number]): [number, number] {
  if (set.boardEdge) return [hw, hh];
  const [x0, y0, x1, y1] = cam.rect;
  let vx = hw, vy = hh;
  // The largest box round the middle inside the ground the drawing area shows.
  for (const [sx, sy] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
    const [gx, gy] = cam.ground(sx, sy);
    vx = Math.min(vx, Math.abs(gx));
    vy = Math.min(vy, Math.abs(gy));
  }
  return [Math.max(DECK_LEAST * 2, vx), Math.max(DECK_LEAST * 2, vy)];
}

/** The least score Auto keeps a deck at: below it the picture has no room for one. */
const AUTO_LEAST = 0.2;
/** What a deck's shadow costs its site where it falls all on bare paper. */
const SHADE_COST = 1;
/** How much room a card's notch post needs beyond its end, mm. */
const NOTCH_ROOM = 3.5;
/** Most candidate middles along each of a parent's sides. */
const STEPS = 16;
/** Headroom kept over a deck's parts for the drawing area, mm, as `boardSize()` keeps over the main board's. */
const PART_ROOM = 14;

/**
 * Where each deck stands: its size from its spec or its function and Deck size, its middle from its
 * spec or, where that is left to the layout, the best scoring site (`ctx`), kept inside its parent
 * and snapped to the parts' grid from its parent's middle, so the link's pins are on both boards'
 * grids; then its posts and its link's halves. A deck that would overlap another on its parent is
 * left out (`report.missing`), as is an Auto deck with no good site, and the decks standing on it.
 */
export function siteDecks(decks: readonly DeckSpec[], set: Settings, [mhw, mhh]: [number, number], ctx?: SiteContext): DeckSite[] {
  const out: DeckSite[] = [];
  const kept: (DeckSite | null)[] = [];
  const auto = set.stacking === 'auto';
  // Where a deck's shadow falls on the board, per drawn mm of its height, as render() casts it in
  // the reference sun the layout measures with, so the sun never moves a deck.
  const { sunAngle, sunHeight } = REFERENCE_SETTINGS;
  const sun = (sunBearing({ bearing: set.bearing, sunAngle }) * Math.PI) / 180, reach = 1 / Math.tan((Math.max(5, sunHeight) * Math.PI) / 180);
  const fall: [number, number] = [-Math.sin(sun) * reach, -Math.cos(sun) * reach];
  decks.forEach((spec, k) => {
    const parent = spec.on < 0 ? { hw: mhw, hh: mhh, x: 0, y: 0, z: 0 } : kept[spec.on];
    if (!parent) {
      kept.push(null);
      out.push({ ...blank(spec, set), report: { missing: true } });
      return;
    }
    const report: DeckReport = {};
    const roleId = roleOf(spec), role = ROLES[roleId];
    const link = linkOf(spec, decks.some((o) => o.on === k));
    const gap = gapOf(spec);
    const thickness = spec.thickness;
    const z = parent.z + gap * set.heightScale + thickness;
    const shape = spec.shape;
    // Castellated pads and a card's socket reach out past the deck, so such decks keep further in.
    const inset = link === 'castellated' || link === 'card' ? EDGE_LINK_INSET : DECK_INSET;
    const room = (h: number) => h - inset;
    const siblings = out.filter((o) => o.on === spec.on && !o.report.missing);
    /** Its half sizes, lying one way or the other, clamped into its parent, and the room a card's socket and notch need beyond its ends. */
    const sized = (alongX: boolean): [number, number, number, number] => {
      let hw: number, hh: number;
      if (spec.size) [hw, hh] = [parent.hw * spec.size[0], parent.hh * spec.size[1]];
      else {
        // Deck size runs each function through its own range.
        const share = role.size[0] + (role.size[1] - role.size[0]) * clamp((set.stackSize - 0.2) / 0.8, 0, 1);
        const pl = alongX ? parent.hw : parent.hh, pw = alongX ? parent.hh : parent.hw;
        let l = pl * share, w = pw * share;
        if (role.aspect) w = l / role.aspect;
        // Kept to the lengths such boards are made in, its proportions kept.
        const k = clamp(l, role.mm[0] / 2, role.mm[1] / 2) / l;
        [l, w] = [l * k, Math.min(pw, w * k, role.mm[1] / 2)];
        [hw, hh] = alongX ? [l, w] : [w, l];
      }
      if (shape === 'card') {
        // A card is 22 mm across, as M.2 cards are, and at least half again as long.
        const l = Math.max(CARD_WIDTH * 0.75, alongX ? hw : hh);
        [hw, hh] = alongX ? [l, CARD_WIDTH / 2] : [CARD_WIDTH / 2, l];
      }
      if (shape === 'round') hw = hh = Math.min(hw, hh);
      const extraX = link === 'card' && alongX ? NOTCH_ROOM : 0, extraY = link === 'card' && !alongX ? NOTCH_ROOM : 0;
      const fx = Math.min(1, (room(parent.hw) - extraX) / hw), fy = Math.min(1, (room(parent.hh) - extraY) / hh);
      if (fx < 1 || fy < 1) report.clamped = true;
      // A round deck shrinks evenly; a rectangle on each side as it must.
      if (shape === 'round') hw = hh = hw * Math.min(fx, fy);
      else [hw, hh] = [hw * fx, hh * fy];
      hw = Math.max(DECK_LEAST, hw);
      hh = Math.max(DECK_LEAST, hh);
      // Castellations run on the grid from the deck's corner, so its edges are on its parent's grid.
      const least = Math.ceil(DECK_LEAST / GRID) * GRID;
      if (link === 'castellated') [hw, hh] = [Math.max(least, inward(hw)), Math.max(least, inward(hh))];
      return [hw, hh, extraX, extraY];
    };
    const fits = (hw: number, hh: number) => hw <= room(parent.hw) + 1e-6 && hh <= room(parent.hh) + 1e-6;
    const apart = (x: number, y: number, hw: number, hh: number) => !siblings.some((o) => Math.abs(o.x - x) < o.hw + hw + DECK_APART && Math.abs(o.y - y) < o.hh + hh + DECK_APART);
    let pick: { cx: number; cy: number; hw: number; hh: number; alongX: boolean; score?: number } | null = null;
    if (spec.at || !ctx) {
      const alongX = spec.size ? spec.size[0] * parent.hw >= spec.size[1] * parent.hh : parent.hw >= parent.hh;
      const [hw, hh, ex, ey] = sized(alongX);
      const [ax, ay] = spec.at ?? [0.5, 0.5];
      const wantX = (2 * ax - 1) * parent.hw, wantY = (1 - 2 * ay) * parent.hh;
      const cx = inward(clamp(wantX, -(room(parent.hw) - hw - ex), room(parent.hw) - hw - ex));
      const cy = inward(clamp(wantY, -(room(parent.hh) - hh - ey), room(parent.hh) - hh - ey));
      if (Math.abs(cx - wantX) > GRID || Math.abs(cy - wantY) > GRID) report.clamped = true;
      if (fits(hw, hh) && apart(parent.x + cx, parent.y + cy, hw, hh)) pick = { cx, cy, hw, hh, alongX };
    } else {
      // The best of the sites its parent offers, by how well the picture and its function suit it there.
      const ways = spec.size || shape === 'round' ? [parent.hw >= parent.hh] : [true, false];
      const step = Math.max(GRID, inward((2 * Math.max(parent.hw, parent.hh)) / STEPS));
      let n = 0;
      for (const alongX of ways) {
        const [hw, hh, ex, ey] = sized(alongX);
        if (!fits(hw + ex, hh + ey)) continue;
        const mx = room(parent.hw) - hw - ex, my = room(parent.hh) - hh - ey;
        for (let i = -Math.floor(mx / step); i <= Math.floor(mx / step); i++)
          for (let j = -Math.floor(my / step); j <= Math.floor(my / step); j++) {
            const cx = i * step, cy = j * step;
            const x = parent.x + cx, y = parent.y + cy;
            if (!apart(x, y, hw, hh)) continue;
            if (spec.on < 0 && ctx.kept?.(x - hw, y - hh, x + hw, y + hh)) continue;
            const s = siteScore(ctx, spec, role, gap, { ...parent, on: spec.on }, cx, cy, hw, hh, z, fall) + hash(set.seed, k, n++, DECK_SALT + 3) * 0.15;
            if (s > (pick?.score ?? -Infinity)) pick = { cx, cy, hw, hh, alongX, score: s }
          }
      }
      if (pick && auto && pick.score! < AUTO_LEAST) pick = null;
    }
    if (!pick) {
      kept.push(null);
      out.push({ ...blank(spec, set), report: { missing: true } });
      return;
    }
    const { cx, cy, hw, hh, alongX } = pick;
    const x = parent.x + cx, y = parent.y + cy;
    const seed = spec.seed ?? 1 + Math.floor(hash(set.seed, k, DECK_SEED_SALT) * SEED_MAX);
    const r = Math.min(spec.corner, hw * 0.3, hh * 0.3);
    // A card's fingers face its parent's middle, its notch the other way.
    const toward = alongX ? -Math.sign(cx) : -Math.sign(cy);
    const end = ((toward || (hash(set.seed, k, LINK_SALT + 3) < 0.5 ? 1 : -1)) * -1) as 1 | -1;
    const joint = joinery(spec, role, link, set.seed, k, hw, hh, cx, cy, gap, alongX, end, shape);
    if (spec.on >= 0) joint.posts = sharedPosts(joint.posts, kept[spec.on]!, x, y, hw, hh);
    const at = (l: LinkPart): LinkPart => ({ ...l, x: x + l.x, y: y + l.y });
    const site: DeckSite = {
      id: spec.id, on: spec.on,
      x, y, z, gap, role: roleId, link,
      posts: joint.posts.map(([px, py]) => [x + px, y + py]),
      lower: joint.lower.map(at),
      upper: joint.upper.map(at),
      report, hw, hh, r, thickness, spec, seed, shape, alongX, end,
      postHoles: link !== 'card',
      notches: [],
      ...(pick.score !== undefined ? { score: pick.score } : {}),
    };
    kept.push(site);
    out.push(site);
  });
  // Every deck's `on` counts among the decks that stand.
  const index = new Map<DeckSite, number>();
  const standing = out.filter((d) => !d.report.missing);
  standing.forEach((d, i) => index.set(d, i));
  return out.map((d) => {
    if (d.report.missing) return d;
    const parent = d.spec.on < 0 ? null : kept[d.spec.on];
    return { ...d, on: parent ? index.get(parent)! : -1 };
  });
}

/**
 * How well a site suits a deck, about 0 to 2: what the picture asks for on the ground its top
 * covers on the sheet, read from the main board's provisional plan where those cells project
 * through the main board's plane; how strongly the picture's edges run along its outline; less
 * what it hides on the main board that can't go under it, and the shade it casts where the picture
 * is light; and how near it stands to where its function stands. −∞ where it leaves the drawing
 * area or half its top would show no picture. `fall` is where its shadow falls per drawn mm of height.
 */
function siteScore(ctx: SiteContext, spec: DeckSpec, role: RoleSpec, gap: number, parent: { hw: number; hh: number; x: number; y: number; on: number }, cx: number, cy: number, hw: number, hh: number, z: number, fall: [number, number]): number {
  const { cam, target: t, plan } = ctx;
  const x = parent.x + cx, y = parent.y + cy;
  const c = cam.deck(x, y, z);
  const [rx0, ry0, rx1, ry1] = cam.rect;
  // It and its parts' headroom stay inside the drawing area.
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const px = c.sx(sx * hw, sy * hh);
    if (px < rx0 || px > rx1 || c.sy(sx * hw, sy * hh, PART_ROOM * ctx.hs) < ry0 || c.sy(sx * hw, sy * hh, 0) > ry1) return -Infinity;
  }
  const cell = (sx: number, sy: number) => {
    const i = Math.floor((sx - t.x0) / t.cell), j = Math.floor((sy - t.y0) / t.cell);
    return i < 0 || j < 0 || i >= t.W || j >= t.H ? -1 : j * t.W + i;
  };
  const N = 6;
  let seen = 0, fit = 0, hide = 0, shade = 0;
  const ox = fall[0] * z, oy = fall[1] * z;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const u = (-1 + (2 * i + 1) / N) * hw, v = (-1 + (2 * j + 1) / N) * hh;
      // Its shadow, hatched dark on the main board where it falls past its footprint: dear where the picture is light.
      if (Math.abs(u + ox) > hw || Math.abs(v + oy) > hh) {
        const ks = cell(cam.sx(x + u + ox, y + v + oy), cam.sy(x + u + ox, y + v + oy, 0));
        if (ks >= 0 && t.weight[ks] >= 0.5) shade += t.tone[ks];
      }
      if (spec.on < 0) {
        // What it would stand over on the main board.
        const k = cellAt(plan, x + u, y + v);
        const zone = k >= 0 ? ZONES[plan.zone[k]] : 'bare';
        if ((zone === 'power' && role !== ROLES.power) || (zone === 'core' && gap < 6 && role !== ROLES.processor)) hide++;
      }
      const sx = c.sx(u, v), sy = c.sy(u, v, 0);
      const k = cell(sx, sy);
      if (k < 0 || t.weight[k] < 0.5) continue;
      seen++;
      const [gx, gy] = cam.ground(sx, sy);
      const p = cellAt(plan, gx, gy);
      if (p >= 0) fit += role.likes[ZONES[plan.zone[p]]] ?? 0;
    }
  if (seen < (N * N) / 2) return -Infinity;
  fit /= seen;
  hide /= N * N;
  shade /= N * N;
  // The picture's edges along its outline, where its edge and shadow draw a strong line.
  let edge = 0;
  const M = 32;
  for (let m = 0; m < M; m++) {
    const a = (m / M) * 4, side = Math.floor(a), f = (a - side) * 2 - 1;
    const [u, v] = side === 0 ? [f * hw, -hh] : side === 1 ? [hw, f * hh] : side === 2 ? [-f * hw, hh] : [-hw, -f * hh];
    const k = cell(c.sx(u, v), c.sy(u, v, 0));
    if (k >= 0) edge += t.edge[k];
  }
  edge = Math.min(1, (edge / M) * 3);
  // Where its function stands on its parent.
  const least = Math.min(parent.hw, parent.hh);
  const ex = parent.hw - hw - Math.abs(cx), ey = parent.hh - hh - Math.abs(cy);
  const middle = 1 - Math.hypot(cx / parent.hw, cy / parent.hh) / Math.SQRT2;
  let stands = middle;
  if (role.stands === 'edge') stands = 1 - Math.min(ex, ey) / least;
  else if (role.stands === 'corner') stands = 1 - (ex + ey) / (2 * least);
  else if (role.stands === 'core') stands = middle * 0.5;
  else if (role.stands === 'beside') {
    let sx = 0, sy = 0, n = 0;
    for (let k = 0; k < plan.W * plan.H; k++)
      if (plan.zone[k] === CORE_ZONE) {
        sx += plan.x0 + ((k % plan.W) + 0.5) * plan.cell;
        sy += plan.y0 + (Math.floor(k / plan.W) + 0.5) * plan.cell;
        n++;
      }
    if (n) stands = Math.max(0, 1 - Math.abs(Math.hypot(x - sx / n, y - sy / n) - Math.max(hw, hh) - 6) / least);
  }
  return fit + edge * 0.6 - hide * 1.5 - shade * SHADE_COST + clamp(stands, 0, 1) * 0.5;
}

const CORE_ZONE = ZONES.indexOf('core');

/** A deck left out: where it would have stood matters no more. */
function blank(spec: DeckSpec, set: Settings): DeckSite {
  return { id: spec.id, on: spec.on, x: 0, y: 0, z: 0, gap: gapOf(spec), role: roleOf(spec), link: linkOf(spec), posts: [], lower: [], upper: [], report: {}, hw: 0, hh: 0, r: 0, thickness: spec.thickness, spec, seed: set.seed, shape: spec.shape, alongX: true, end: 1, postHoles: true, notches: [] };
}

/** The part each link puts on its two boards, and what tells its variants apart (`size[3]`). */
const LINK_PARTS: Record<LinkKind, { lower: string; upper: string | null; variant: number }> = {
  headers: { lower: 'link', upper: 'link-top', variant: 0 },
  stacking: { lower: 'link', upper: 'link-top', variant: 1 },
  mezzanine: { lower: 'mezz', upper: null, variant: 0 },
  castellated: { lower: 'castle', upper: 'castle-top', variant: 0 },
  card: { lower: 'card-socket', upper: 'card-fingers', variant: 0 },
};
/** Kinds of part that join a deck to its parent: they are meant to touch it, so the headroom rule leaves them out. */
export const LINK_PART_KINDS = new Set(['link', 'link-top', 'mezz', 'castle', 'castle-top', 'card-socket', 'card-fingers']);

/**
 * A deck's posts and its link's halves, in its own frame.
 * - Headers run along one long edge, 1.5 mm in: one 2 × N strip as on a hat, or two single rows on
 *   opposite edges as on a shield, as `LINK_SALT` has it, on the edge facing its parent's middle.
 *   Stacking headers the same, with sockets on the deck. A sensor deck has one single row.
 * - A mezzanine is one fine-pitch connector under the middle, or two at the ends from 40 mm.
 * - Castellations run round the long edges, and one short edge as `LINK_SALT` has it: pads on
 *   the parent standing out from under the deck, half-holes on the deck.
 * - A card's fingers go into a low socket at the end facing its parent's middle.
 * Posts stand at the corners, 3.5 mm in, on decks 40 mm across or more, two on a diagonal from
 * 20 mm; where they would leave the link no room, on the edge away from it. Castellated decks and
 * mezzanines under 20 mm have none; a card has one, in its notch. A round deck's stand on its
 * circle, along its link and opposite it.
 */
function joinery(spec: DeckSpec, role: RoleSpec, link: LinkKind, seed: number, k: number, hw: number, hh: number, cx: number, cy: number, gap: number, alongX: boolean, end: 1 | -1, shape: DeckShape): { posts: [number, number][]; lower: LinkPart[]; upper: LinkPart[] } {
  const half = alongX ? hw : hh, across = alongX ? hh : hw;
  const toParent = alongX ? -Math.sign(cy) : -Math.sign(cx);
  const side = toParent || (hash(seed, k, LINK_SALT) < 0.5 ? -1 : 1);
  const least = Math.min(hw, hh) * 2;
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const diagonal = hash(seed, k, LINK_SALT + 2) < 0.5 ? [corners[0], corners[2]] : [corners[1], corners[3]];
  const atCorners = (cs: [number, number][]): [number, number][] => cs.map(([sx, sy]) => [sx * (hw - POST_IN), sy * (hh - POST_IN)]);
  // A point along the deck's length and across it, in its frame.
  const P = (a: number, b: number): [number, number] => (alongX ? [a, b] : [b, a]);
  const parts = LINK_PARTS[link];
  const pair = (s: PartSpec, a: number, b: number, rot: 0 | 1 | 2 | 3, upperSize?: number[], edge = false) => {
    const [x, y] = P(a, b);
    return {
      lower: { ...s, kind: parts.lower, x, y, rot, ...(edge ? { edge } : {}) } as LinkPart,
      upper: parts.upper ? ({ kind: parts.upper, size: upperSize ?? s.size, x, y, rot, ...(edge ? { edge } : {}) } as LinkPart) : null,
    };
  };
  const out: { lower: LinkPart; upper: LinkPart | null }[] = [];
  let posts: [number, number][] = [];
  const mode = spec.posts;
  if (link === 'headers' || link === 'stacking') {
    const shield = !role.single && hash(seed, k, LINK_SALT + 1) < 0.5 && across >= 12;
    let wanted: [number, number][] = mode === 'none' ? [] : mode === 'corners' || least >= 40 ? corners : least >= 20 ? diagonal : [];
    const reserve = POST_IN + POST_KEEP + 1;
    const count = (ends: number) => Math.floor((2 * half - 2 * ends) / 2.54);
    const onEdge = (c: [number, number], s: number) => (alongX ? c[1] : c[0]) === s;
    const sides = shield ? [-1, 1] : [side];
    let n = count(wanted.some((c) => sides.some((s) => onEdge(c, s))) && shape !== 'round' ? reserve : 2);
    if (n < 4 && wanted.length) {
      // No room between the posts: they stand on the far edge alone, and the link has the near one.
      wanted = shield ? [] : corners.filter((c) => onEdge(c, -side));
      n = count(2);
    }
    const rows = shield || role.single ? 1 : 2;
    const depth = rows * 1.27 + 0.3;
    const off = inward(across - LINK_IN - depth);
    // A round deck's link keeps inside its circle, as long as the chord its outer side runs on.
    if (shape === 'round') n = Math.min(n, Math.floor((2 * Math.sqrt(Math.max(0, across ** 2 - (off + depth) ** 2)) - 3) / 2.54));
    n = clamp(n, 2, 20);
    for (const s of sides) out.push(pair({ kind: 'link', size: [n, rows, gap, parts.variant] }, 0, s * off, alongX ? 0 : 1));
    posts = atCorners(wanted);
  } else if (link === 'mezzanine') {
    // Fine-pitch pins, 0.635 mm apart in two rows, as long as a third of the deck, at most 20 mm.
    const two = 2 * half >= 40;
    const len = Math.min(20, (2 * half) / (two ? 4 : 2.5));
    const n = clamp(Math.floor(len / 0.635), 10, 32);
    const reach = (n * 0.635) / 2 + 1.2;
    for (const a of two ? [-1, 1] : [0]) out.push(pair({ kind: 'mezz', size: [n, gap] }, inward(a * (half - reach - POST_IN - POST_KEEP)), 0, alongX ? 0 : 1));
    posts = atCorners(mode === 'none' ? [] : mode === 'corners' || least >= 40 ? corners : least >= 20 ? diagonal : []);
  } else if (link === 'castellated') {
    // Half-holes on the grid along each long edge, and one short edge unless it is a radio's antenna end.
    const ends = role === ROLES.radio ? [-end] : hash(seed, k, LINK_SALT + 1) < 0.5 ? [end] : [];
    const edges: { a: number; b: number; len: number; out: [number, number] }[] = [
      { a: 0, b: -across, len: half, out: [0, -1] },
      { a: 0, b: across, len: half, out: [0, 1] },
      ...ends.map((e) => ({ a: e * half, b: 0, len: across, out: [e, 0] as [number, number] })),
    ];
    for (const e of edges) {
      const n = clamp(Math.floor((2 * e.len - 2 * (GRID + 2.5)) / GRID), 3, 40);
      // Just in from the edge, on the grid; the pads reach the edge and stand out past it.
      const [ox, oy] = alongX ? e.out : [e.out[1], e.out[0]];
      const a = e.a - Math.sign(e.out[0]) * GRID, b = e.b - Math.sign(e.out[1]) * GRID;
      const rot = (ox === 1 ? 3 : ox === -1 ? 1 : oy === 1 ? 0 : 2) as 0 | 1 | 2 | 3;
      out.push(pair({ kind: 'castle', size: [n] }, a, b, rot, undefined, true));
    }
    posts = [];
  } else {
    // A card: fingers in a socket at one end, a post in the notch at the other.
    const n = clamp(Math.floor((2 * across - 4) / 0.635), 12, 40);
    out.push(pair({ kind: 'card-socket', size: [n, gap] }, inward(-end * (half - 1.27)), 0, (alongX ? (end > 0 ? 1 : 3) : end > 0 ? 2 : 0) as 0 | 1 | 2 | 3, [n], true));
    posts = mode === 'none' ? [] : [P(end * half, 0)];
  }
  // A round deck's posts stand on its circle clear of its link: at the ends of the diameter along
  // it, and, for four, opposite it.
  if (shape === 'round' && posts.length) {
    const R = half - POST_IN;
    posts = [P(-R, 0), P(R, 0), ...(posts.length > 2 ? [P(0, -side * R)] : [])];
  }
  return { posts, lower: out.map((o) => o.lower), upper: out.flatMap((o) => (o.upper ? [o.upper] : [])) };
}

/**
 * A deck's posts where it stands on another deck: its parent's own posts where they all lie well
 * inside it, as a deck the size of its parent stands on its parent's corner holes; otherwise its
 * own, less any that would stand on its parent's half of its parent's link. In its own frame.
 */
function sharedPosts(posts: [number, number][], parent: DeckSite, x: number, y: number, hw: number, hh: number): [number, number][] {
  const theirs = parent.posts.map(([px, py]) => [px - x, py - y] as [number, number]);
  if (theirs.length && theirs.every(([px, py]) => Math.abs(px) <= hw - POST_IN + 0.5 && Math.abs(py) <= hh - POST_IN + 0.5)) return theirs;
  const clash = ([px, py]: [number, number]) =>
    theirs.some(([qx, qy]) => Math.abs(qx - px) < 2 * POST_KEEP && Math.abs(qy - py) < 2 * POST_KEEP) ||
    parent.upper.some((l) => {
      const f = footprint(l.kind, l.size);
      const [cx, cy] = l.rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
      return Math.abs(l.x - x - px) < cx + POST_KEEP && Math.abs(l.y - y - py) < cy + POST_KEEP;
    });
  return posts.filter((p) => !clash(p));
}

/** Which side of the drawing, as seen on the sheet, a board edge facing `n` lies on, as placement names it. */
function sideOf([nx, ny]: [number, number], set: Pick<Settings, 'bearing' | 'tilt'>): EdgeSide {
  const cb = Math.cos((set.bearing * Math.PI) / 180), sb = Math.sin((set.bearing * Math.PI) / 180);
  const across = nx * cb - ny * sb, up = (nx * sb + ny * cb) * Math.sin((set.tilt * Math.PI) / 180);
  return Math.abs(across) >= Math.abs(up) ? (across > 0 ? 'right' : 'left') : up > 0 ? 'far' : 'near';
}

/**
 * The settings a deck is laid out with: the drawing's, then its function's, then its own values,
 * rules and types, with its own seed. Its edge connectors face outwards, on the edges near its
 * parent's, and it carries no mounting holes: its posts hold it.
 */
export function deckSettings(set: Settings, site: DeckSite, parent: { hw: number; hh: number; x: number; y: number }): Settings {
  const spec = site.spec;
  const role = ROLES[site.role];
  const own: Partial<Record<keyof Settings, unknown>> = {};
  for (const [k, v] of Object.entries(spec.values) as [MaskKey, number][]) {
    if (isSwitch(k)) own[k] = v >= 0.5;
    else if (k === 'imageHighlight') {
      own.imagePreserveSpace = v <= 1;
      if (v <= 1) own.imageHighlight = v;
    } else own[k] = v;
  }
  const parts = spec.parts ?? role.parts;
  const carried = parts && new Set<PartTypeId>(parts);
  const exoticsOf = role.exotics && new Set<ExoticTypeId>(role.exotics);
  const exotics = spec.exotics.length ? validExoticTypes(spec.exotics) : exoticsOf ? set.exotics.filter((t) => exoticsOf.has(t)) : set.exotics;
  // The edges that face outwards: those within a fifth of its parent's half from its parent's edge, or the nearest.
  const gaps: [EdgeSide, number][] = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).map((n) => {
    const reach = n[0] ? parent.hw - (site.hw + n[0] * (site.x - parent.x)) : parent.hh - (site.hh + n[1] * (site.y - parent.y));
    return [sideOf(n, set), reach / (n[0] ? parent.hw : parent.hh)];
  });
  const near = gaps.filter(([, g]) => g < 0.2).map(([s]) => s);
  const allowed = new Set(set.connectorEdges);
  const edges = near.length ? near : [gaps.reduce((a, b) => (b[1] < a[1] ? b : a))[0]];
  const rules = [...(spec.rules ?? []), ...(role.set.partRules ?? []), ...set.partRules];
  const ruled = new Set<string>();
  return {
    ...set,
    ...role.set,
    ...(own as Partial<Settings>),
    seed: site.seed,
    boardEdge: true,
    mountingHoles: false,
    cornerRadius: site.r,
    imageMasks: [],
    imagePins: [],
    art: '',
    // The first rule for a type wins: the deck's own, then its function's, then the drawing's.
    partRules: rules.filter((r) => !ruled.has(r.type) && !!ruled.add(r.type)),
    partsOff: carried ? PART_TYPE_IDS.filter((t) => !carried.has(t)) : set.partsOff,
    exotics,
    connectorEdges: [...new Set(edges)].filter((e) => allowed.has(e)),
    stacking: 'off',
    decks: [],
  };
}

/**
 * What decks take from the boards under them: the types each takes, at chance 0, and the blocks,
 * at −1, on every board under it in its tower. `level` 0 is the main board, k + 1 the kth deck.
 */
export function takenFrom(set: Settings, level: number, sites: readonly DeckSite[]): Settings {
  const standing = sites.filter((d) => !d.report.missing);
  const types = new Set<ComponentTypeId>();
  const blocks = new Set<'mixCore' | 'mixPower'>();
  standing.forEach((d) => {
    // Up its tower from it: does it stand on this board, or on a deck standing on it?
    for (let on = d.on; ; on = standing[on].on) {
      if (on + 1 === level) {
        ROLES[d.role].takes.forEach((t) => types.add(t));
        ROLES[d.role].takesBlocks.forEach((b) => blocks.add(b));
        break;
      }
      if (on < 0) break;
    }
  });
  if (!types.size && !blocks.size) return set;
  const rules = [...[...types].map((t) => ({ ...neutralRule(t), chance: 0 })), ...set.partRules.filter((r) => !types.has(r.type))];
  return { ...set, partRules: rules, ...Object.fromEntries([...blocks].map((b) => [b, -1])) };
}

/**
 * What a deck's function must carry, as pins in its own frame, put down before anything else:
 * a processor on a processor module, a radio module at a radio deck's outward end with a coaxial
 * socket at the other, a display and controls in a row across a front panel (or Nixie tubes when
 * they are on), regulators on a power deck, a row of memory chips, a microphone on a sensor deck.
 */
export function anchors(site: DeckSite, set: Settings, [parentX, parentY]: [number, number] = [0, 0]): PlacedPin[] {
  const { hw, hh, alongX, end } = site;
  const half = alongX ? hw : hh;
  const P = (a: number, b = 0): [number, number] => (alongX ? [a, b] : [b, a]);
  const pin = (i: number, kind: PlacedPin['kind'], [x, y]: [number, number]): PlacedPin => ({ id: `${site.id}:anchor${i}`, kind, x, y });
  switch (site.role) {
    case 'processor':
      return [pin(0, 'processor', [0, 0]), pin(1, 'crystal', P(half * 0.6, 0))];
    case 'radio': {
      // The antenna end faces out from its parent's middle.
      return [pin(0, 'radio', P(end * half * 0.45)), pin(1, 'coax', P(-end * half * 0.6))];
    }
    case 'panel': {
      if (set.exotics.includes('nixies')) return [pin(0, 'nixies', [0, 0])];
      const n = Math.max(1, Math.min(4, Math.floor((2 * half) / 22)));
      const out: PlacedPin[] = [pin(0, 'display', P(-half * 0.5))];
      for (let i = 0; i < n; i++) out.push(pin(i + 1, i % 2 ? 'encoder' : 'pot', P(half * (0.1 + (0.8 * i) / Math.max(1, n)), 0)));
      return out;
    }
    case 'power':
      return [pin(0, 'switcher', P(-half * 0.4)), pin(1, 'linear', P(half * 0.4))];
    case 'memory': {
      const n = Math.max(2, Math.min(8, Math.floor((2 * half - 8) / 12)));
      return Array.from({ length: n }, (_, i) => pin(i, 'logicChip', P(-half + 6 + ((2 * half - 12) * (i + 0.5)) / n)));
    }
    case 'sensors':
      return [pin(0, 'mic', [0, 0])];
    case 'connectors': {
      // Edge connectors along its long edge nearest its parent's, opening outwards.
      const [ox, oy] = alongX ? [0, Math.sign(site.y - parentY) || 1] : [Math.sign(site.x - parentX) || 1, 0];
      const kinds: PlacedPin['kind'][] = ['usbc', 'jack', 'terminal', 'usba'];
      const n = Math.max(1, Math.min(4, Math.floor((2 * half) / 20)));
      return Array.from({ length: n }, (_, i) => {
        const a = -half + ((2 * half) * (i + 0.5)) / n;
        const [x, y] = alongX ? [a, oy * hh] : [ox * hw, a];
        return { ...pin(i, kinds[i % kinds.length], [x, y]), out: [ox, oy] as [number, number] };
      });
    }
    default:
      return [];
  }
}

/** A deck's outline in its own frame, inset by `d` mm: its shape, with a card's notch and a notched deck's bites. */
export function deckOutline(site: Pick<DeckSite, 'hw' | 'hh' | 'r'> & Partial<Pick<DeckSite, 'shape' | 'alongX' | 'end' | 'notches'>>, d = 0): number[] {
  const hw = site.hw - d, hh = site.hh - d;
  switch (site.shape) {
    case 'round':
      return circle(0, 0, hw, 48);
    case 'chamfer': {
      const c = Math.max(0.01, Math.min(Math.max(1, site.r) - d * 0.41, hw * 0.4, hh * 0.4));
      return [-hw + c, -hh, hw - c, -hh, hw, -hh + c, hw, hh - c, hw - c, hh, -hw + c, hh, -hw, hh - c, -hw, -hh + c];
    }
    case 'card':
      return cardRing(site.alongX ?? true, site.end ?? 1, site.alongX ?? true ? hw : hh, site.alongX ?? true ? hh : hw, Math.max(0.01, site.r - d), CARD_NOTCH + d);
    case 'notched':
      if (site.notches?.length) return bitten(hw, hh, site.notches.map(([x0, y0, x1, y1]) => [x0 - d, y0 - d, x1 + d, y1 + d] as Box));
      return boardOutline(hw, hh, 0.01);
    default:
      return boardOutline(hw, hh, Math.max(0.01, site.r - d));
  }
}

/** A card: a rounded rectangle `l` by `w` half sizes with a half-round notch at its `end`, turned to lie along x or y. Counter-clockwise. */
function cardRing(alongX: boolean, end: 1 | -1, l: number, w: number, r: number, notch: number): number[] {
  const out: number[] = [];
  const arc = (cx: number, cy: number, rr: number, a0: number, a1: number, n: number) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      out.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
  };
  const h = Math.PI / 2;
  arc(l - r, -w + r, r, -h, 0, 4);
  // The notch, cut inwards from the far end.
  arc(l, 0, notch, -h, -3 * h, 10);
  arc(l - r, w - r, r, 0, h, 4);
  arc(-l + r, w - r, r, h, 2 * h, 4);
  arc(-l + r, -w + r, r, 2 * h, 3 * h, 4);
  // Turned so its notch is at `end` of its length: a half or quarter turn keeps it counter-clockwise.
  for (let i = 0; i < out.length; i += 2) {
    const x = out[i] * end, y = out[i + 1] * end;
    if (alongX) [out[i], out[i + 1]] = [x, y];
    else [out[i], out[i + 1]] = [-y, x];
  }
  return out;
}

/** A rectangle with rectangular bites cut from its edges, as one counter-clockwise ring with its straight runs merged. */
function bitten(hw: number, hh: number, bites: readonly Box[]): number[] {
  const xs = [...new Set([-hw, hw, ...bites.flatMap((b) => [clamp(b[0], -hw, hw), clamp(b[2], -hw, hw)])])].sort((a, b) => a - b);
  const ys = [...new Set([-hh, hh, ...bites.flatMap((b) => [clamp(b[1], -hh, hh), clamp(b[3], -hh, hh)])])].sort((a, b) => a - b);
  const W = xs.length - 1, H = ys.length - 1;
  const inside = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= W || j >= H) return false;
    const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2;
    return !bites.some((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3]);
  };
  // Every boundary edge, inside on its left, keyed by where it starts.
  const next = new Map<string, [number, number]>();
  const key = (i: number, j: number) => `${i},${j}`;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (!inside(i, j)) continue;
      if (!inside(i, j - 1)) next.set(key(i, j), [i + 1, j]);
      if (!inside(i + 1, j)) next.set(key(i + 1, j), [i + 1, j + 1]);
      if (!inside(i, j + 1)) next.set(key(i + 1, j + 1), [i, j + 1]);
      if (!inside(i - 1, j)) next.set(key(i, j + 1), [i, j]);
    }
  const pts: [number, number][] = [];
  let at: [number, number] = [0, 0];
  for (let guard = 0; guard <= next.size; guard++) {
    pts.push(at);
    const n = next.get(key(...at));
    if (!n || (n[0] === 0 && n[1] === 0)) break;
    at = n;
  }
  // Keep only the corners.
  const out: number[] = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[(k + pts.length - 1) % pts.length], b = pts[k], c = pts[(k + 1) % pts.length];
    if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) continue;
    out.push(xs[b[0]], ys[b[1]]);
  }
  return out;
}

/**
 * The ground a shaped deck's outline cuts from its rectangle, grown by the clearance a part keeps
 * from an edge, as an `ArtKeep` with no shapes of its own: placement and routing keep off it, as
 * they keep off board art. Its straight edges are left to the rules every board's edge keeps, so
 * edge connectors still stand on them. Nothing for a rectangle.
 */
export function outlineKeep(site: DeckSite, clear: number): ArtKeep | undefined {
  if (site.shape === 'rect' || (site.shape === 'notched' && !site.notches.length)) return undefined;
  const keep = new ArtKeep([], site.hw, site.hh, 0);
  const res = ArtKeep.RES;
  const pixels = (ring: number[]) => ring.map((v, i) => (v + (i % 2 ? site.hh : site.hw)) / res);
  const fill = (ring: number[], v: number) => scan([pixels(ring)], keep.W, keep.H, (y, xa, xb) => keep.cells.fill(v, y * keep.W + xa, y * keep.W + xb + 1));
  fill(boardOutline(site.hw - clear, site.hh - clear, 0.01), 1);
  fill(deckOutline(site, clear), 0);
  return keep;
}

/**
 * The ground a castellated deck covers on its parent, in the parent's frame, kept with the parent's
 * art keep, so nothing is routed under it (its headroom already keeps parts out). The band its
 * pads take round its edge stays open, so they can be put down and reached.
 */
export function underKeep(hw: number, hh: number, unders: readonly Under[], art?: ArtKeep): ArtKeep | undefined {
  const solid = unders.filter((u) => u.deck.link === 'castellated');
  if (!solid.length) return art;
  const keep = new ArtKeep([], hw, hh, 0);
  if (art) keep.cells.set(art.cells);
  const res = ArtKeep.RES;
  for (const u0 of solid) {
    const u = { x0: u0.x0 + CASTLE_BAND, y0: u0.y0 + CASTLE_BAND, x1: u0.x1 - CASTLE_BAND, y1: u0.y1 - CASTLE_BAND };
    const i0 = Math.max(0, Math.floor((u.x0 + hw) / res)), i1 = Math.min(keep.W - 1, Math.ceil((u.x1 + hw) / res) - 1);
    const j0 = Math.max(0, Math.floor((u.y0 + hh) / res)), j1 = Math.min(keep.H - 1, Math.ceil((u.y1 + hh) / res) - 1);
    for (let j = j0; j <= j1; j++) keep.cells.fill(1, j * keep.W + i0, j * keep.W + i1 + 1);
  }
  return keep;
}

/**
 * Which board shows at each cell of a sheet grid: 0 the main board, k + 1 the kth deck, where its
 * slab (its top face and its edge) is nearest. Decks are drawn lowest first, so a higher one wins.
 */
export function coverMap(grid: Grid, cam: Camera, decks: readonly { x: number; y: number; z: number; thickness: number; outline: number[] }[]): Uint8Array {
  const out = new Uint8Array(grid.W * grid.H);
  decks.forEach((d, k) => {
    const c = cam.deck(d.x, d.y, d.z);
    const r = d.outline, n = r.length / 2;
    const px = (x: number, y: number, z: number) => [(c.sx(x, y) - grid.x0) / grid.cell, (c.sy(x, y, z) - grid.y0) / grid.cell];
    const top: number[] = [], bottom: number[] = [];
    for (let i = 0; i < n; i++) {
      top.push(...px(r[i * 2], r[i * 2 + 1], 0));
      bottom.push(...px(r[i * 2], r[i * 2 + 1], -d.thickness));
    }
    const fill = (ring: number[]) => scan([ring], grid.W, grid.H, (y, xa, xb) => out.fill(k + 1, y * grid.W + xa, y * grid.W + xb + 1));
    fill(top);
    fill(bottom);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      fill([top[i * 2], top[i * 2 + 1], top[j * 2], top[j * 2 + 1], bottom[j * 2], bottom[j * 2 + 1], bottom[i * 2], bottom[i * 2 + 1]]);
    }
  });
  return out;
}

/** Which board of the stack shows at a point of the sheet, by the cover map on `grid`: 0 the main board, k the k-th deck standing. */
export function levelAt(cover: Uint8Array, grid: Grid, sx: number, sy: number): number {
  const i = Math.floor((sx - grid.x0) / grid.cell), j = Math.floor((sy - grid.y0) / grid.cell);
  return i < 0 || j < 0 || i >= grid.W || j >= grid.H ? 0 : cover[j * grid.W + i];
}

/** A point dropped on the main board's top face, moved onto the deck that shows over it, in the deck's frame. */
export function onDeck(cam: Camera, d: Pick<DeckSite, 'x' | 'y' | 'z'>, x: number, y: number): [number, number] {
  return cam.deck(d.x, d.y, d.z).ground(cam.sx(x, y), cam.sy(x, y, 0));
}

/** A pin dropped on the main board, moved onto the deck that shows over it: an edge pin onto the deck's nearest edge, facing out. */
export function pinOnDeck(p: PlacedPin, cam: Camera, d: Pick<DeckSite, 'x' | 'y' | 'z' | 'hw' | 'hh'>): PlacedPin {
  const [u, v] = onDeck(cam, d, p.x, p.y);
  if (PIN_KINDS[p.kind].stage !== 'edge') return { ...p, x: u, y: v };
  const e = edgePoint([-d.hw, -d.hh, d.hw, d.hh], u, v);
  return { ...p, x: e.x, y: e.y, out: [e.nx, e.ny] };
}

/** The target as one board of the stack reads it: no weight wherever another board shows. */
export function boardTarget(t: Target, cover: Uint8Array, level: number): Target {
  const weight = t.weight.slice();
  for (let i = 0; i < weight.length; i++) if (cover[i] !== level) weight[i] = 0;
  return { ...t, weight };
}

/** Ground under a deck on the board it stands on, in that board's frame: what may stand there. */
export type Under = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The tallest part that may stand under it, real mm: its gap less 1 mm. */
  headroom: number;
  /** Its gap, real mm. */
  gap: number;
  /** The kinds of part it turned away. */
  refused: Set<string>;
  /** The deck it lies under. */
  deck: DeckSite;
};

/** How far from a deck's footprint a heat sink keeps, mm. */
export const SINK_APART = 3;

/** Types of component that never stand under a deck: what must be seen, reached, plugged or cooled. */
const BARRED = new Set<ComponentTypeId>([
  'headers', 'connectors', 'switches', 'knobs', 'displays', 'leds', 'sensors', 'sounders', 'modules', 'power',
  'valves', 'nixies', 'vfds', 'dekatrons', 'filamentLamps', 'relays', 'airCaps', 'waferSwitches', 'humiditySensors',
  'movingMeters', 'flipDots', 'magicEyes', 'cameras', 'pirSensors', 'rangefinders', 'fans', 'speakers', 'opticalEncoders', 'transformers',
]);

/**
 * Whether a part is barred from ground a deck covers: anything hot, and anything that must be seen,
 * reached or plugged in, a cell holder and an upright test loop among them. A flat test point may stand there.
 */
export function barredUnder(s: PartSpec): boolean {
  if (s.sink) return true;
  if (s.kind === 'loop-tp' || s.kind === 'cell') return true;
  const t = partType(s.kind, s.size);
  return !!t && BARRED.has(t);
}

/** The ground each deck standing on a board covers, in that board's frame. */
export function undersOn(level: number, sites: readonly DeckSite[], origin: readonly [number, number, number]): Under[] {
  return sites.filter((d) => !d.report.missing && d.on + 1 === level).map((d) => ({
    x0: d.x - d.hw - origin[0], y0: d.y - d.hh - origin[1], x1: d.x + d.hw - origin[0], y1: d.y + d.hh - origin[1],
    headroom: d.link === 'castellated' ? -1 : Math.max(0, d.gap - 1), gap: d.gap, refused: new Set<string>(), deck: d,
  }));
}

/** What placement does for the stack on one board: its decks' posts and link halves first, and the ground under its decks. */
export type PlaceStack = {
  /** Holes for posts, in this board's frame. */
  holes: [number, number][];
  /** The links' halves on this board, in its frame; `placed` says which found room. */
  links: LinkPart[];
  placed: boolean[];
  /** The ground under the decks standing on this board. */
  under: Under[];
};

/** How far in from a castellated deck's edge its pads reach on its parent, mm. */
const CASTLE_BAND = 4.5;

/** How deep into a notched deck a tall part on its parent may reach and be cut round, as a share of the deck's size that way. */
const NOTCH_DEPTH = 1 / 3;
/** How far a notch keeps from the part it is cut round, mm. */
const NOTCH_CLEAR = 1;

/**
 * The bite a notched deck would take round a part on its parent (its courtyard `x0`–`y1`, in the
 * parent's frame) that can't stand under it: the courtyard grown by 1 mm, run out to the deck's
 * nearest edge, where it reaches less than a third into the deck and clear of the deck's link and
 * posts. Null where the deck can't be cut round it.
 */
export function notchFor(u: Under, x0: number, y0: number, x1: number, y1: number): Box | null {
  const d = u.deck;
  if (d.shape !== 'notched') return null;
  const w = u.x1 - u.x0, h = u.y1 - u.y0;
  const reach: [number, number][] = [[x1 - u.x0, w], [u.x1 - x0, w], [y1 - u.y0, h], [u.y1 - y0, h]];
  let side = -1, best = Infinity;
  reach.forEach(([r, size], i) => {
    if (r / size < best) [best, side] = [r / size, i];
  });
  if (best > NOTCH_DEPTH) return null;
  const c = NOTCH_CLEAR;
  // In the deck's frame, open to the edge it is cut from.
  const ox = u.x0 + d.hw, oy = u.y0 + d.hh;
  const bite: Box = [x0 - c - ox, y0 - c - oy, x1 + c - ox, y1 + c - oy];
  if (side === 0) bite[0] = -d.hw - 1;
  else if (side === 1) bite[2] = d.hw + 1;
  else if (side === 2) bite[1] = -d.hh - 1;
  else bite[3] = d.hh + 1;
  const hit = (b: Box) => bite[0] < b[2] && bite[2] > b[0] && bite[1] < b[3] && bite[3] > b[1];
  for (const l of [...d.lower, ...d.upper]) {
    const f = footprint(l.kind, l.size);
    const [cx, cy] = l.rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
    const lx = l.x - d.x, ly = l.y - d.y;
    if (hit([lx - cx, ly - cy, lx + cx, ly + cy])) return null;
  }
  for (const [px, py] of d.posts) if (hit([px - d.x - POST_KEEP, py - d.y - POST_KEEP, px - d.x + POST_KEEP, py - d.y + POST_KEEP])) return null;
  return bite;
}

/** The bites a notched deck takes round the parts its parent put down under its edge, in its own frame. */
export function cutNotches(u: Under, parts: readonly { kind: string; size: number[]; sink?: boolean; x: number; y: number; cx: number; cy: number; h: number }[]): void {
  const d = u.deck;
  if (d.shape !== 'notched') return;
  // In place, so every copy of the deck sees them.
  d.notches.length = 0;
  for (const p of parts) {
    if (LINK_PART_KINDS.has(p.kind)) continue;
    const x0 = p.x - p.cx, y0 = p.y - p.cy, x1 = p.x + p.cx, y1 = p.y + p.cy;
    if (x1 <= u.x0 || x0 >= u.x1 || y1 <= u.y0 || y0 >= u.y1) continue;
    if (!barredUnder(p) && p.h <= u.headroom) continue;
    const bite = notchFor(u, x0, y0, x1, y1);
    if (bite) d.notches.push(bite);
  }
}

/**
 * A deck as it stands, as the panel's Make editable keeps it: its function, size and place as the
 * layout chose them, as shares of its parent's, so it can be moved on from there. A deck that
 * found no room keeps its spec as it was.
 */
export function editableSpec(d: DeckSite, sites: readonly DeckSite[], [mhw, mhh]: [number, number]): DeckSpec {
  const spec = d.spec;
  if (d.report.missing) return spec;
  const p = spec.on < 0 ? { hw: mhw, hh: mhh, x: 0, y: 0 } : sites[spec.on];
  const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
  return {
    ...spec,
    role: d.role,
    size: [r4(clamp(d.hw / p.hw, 0.1, 1)), r4(clamp(d.hh / p.hh, 0.1, 1))],
    at: [r4(clamp(((d.x - p.x) / p.hw + 1) / 2, 0, 1)), r4(clamp((1 - (d.y - p.y) / p.hh) / 2, 0, 1))],
    seed: d.seed,
  };
}
