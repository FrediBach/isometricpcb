/**
 * Shapes drawn on the picture that ask for a block of the board, change settings for that part
 * of it, or tint the picture. A mask's values apply inside it and mix across its feathered edge.
 * Masks stack in order, each mixing towards its own values over what the ones before it left.
 *
 * Shapes are kept in fractions of the picture's width and height, so they stay on the same part
 * of the picture when the crop or the view moves. Their edges and feathers are measured in
 * picture pixels, so a shape looks the same on the board in perspective as on the picture. This
 * module draws nothing: the interface uses it too, to show and edit the masks over the preview.
 */
import { ZONES, type Zone } from './board';
import { apply, type Affine } from './image-map';
import type { Grid } from './image-tone';
import type { Settings } from './settings';
import { validRules, type ComponentTypeId, type PartRule, type RuleValues } from './part-rules';
import { SEED_MAX } from './image-pins';

/** Settings a mask can set for its part of the picture, in the order the panel lists them. */
export const MASK_KEYS = [
  'imageLight', 'imageContrast', 'likeness', 'imageHatching', 'imageHighlight',
  'mixBare', 'mixPour', 'mixTraces', 'mixPassives', 'mixLogic', 'mixCore', 'mixPower',
  'era', 'density', 'smallParts', 'mediumParts', 'largeParts', 'routing', 'contours', 'buses',
  'heightScale', 'pour', 'silkscreen', 'designators', 'heatsinks', 'leads', 'topHatch', 'shadeWalls',
  'humanize',
] as const;
export type MaskKey = (typeof MASK_KEYS)[number];
/** On/off settings a mask can turn on or off: 1 is on, 0 off. Across the feather the nearer side wins. */
export const MASK_SWITCHES = ['pour', 'silkscreen', 'designators', 'heatsinks', 'leads', 'topHatch', 'shadeWalls'] as const satisfies readonly MaskKey[];
export type MaskSwitch = (typeof MASK_SWITCHES)[number];

/** Settings read with the picture, on the target's grid: the picture is read again only for these. */
export const READ_KEYS = ['imageLight', 'imageContrast'] as const satisfies readonly MaskKey[];
/** Settings the board is laid out with: it is laid out again only for these (and the masks' blocks). */
export const LAYOUT_KEYS = ['likeness', 'mixBare', 'mixPour', 'mixTraces', 'mixPassives', 'mixLogic', 'mixCore', 'mixPower', 'era', 'density', 'smallParts', 'mediumParts', 'largeParts', 'routing', 'contours', 'buses', 'heatsinks', 'designators', 'pour'] as const satisfies readonly MaskKey[];
/** Settings each part is drawn with on its own, from where it stands. */
export const PART_KEYS = ['heightScale', 'heatsinks', 'leads', 'topHatch', 'shadeWalls'] as const satisfies readonly MaskKey[];

/** The shapes a mask can take. */
export type MaskShape = 'ellipse' | 'rect' | 'polygon';

/** Blend modes for applying a solid colour to the source picture. */
export const TINT_MODES = ['Colour', 'Normal', 'Multiply', 'Screen', 'Overlay'] as const;
/** A mask's source tint and its strength before the mask's own amount and feather. */
export type SourceTint = { colour: string; mode: (typeof TINT_MODES)[number]; amount: number };

/** A mask over part of the picture, with the settings it changes there. */
export type ImageMask = {
  /** Stable name for the interface; the drawing never reads it. */
  id: string;
  shape: MaskShape;
  /**
   * An ellipse or rectangle: [cx, cy, rx, ry], its middle and half its width and height. A polygon:
   * its corners [x0, y0, x1, y1, …]. In fractions of the picture's width (x) and height (y).
   */
  pts: number[];
  /** Turn of an ellipse or rectangle, degrees clockwise on the picture. */
  angle: number;
  /** How far the corners of a rectangle or polygon are rounded, 0 (sharp) to 1 (as round as the sides allow). */
  round: number;
  /** Width of the soft edge, as a share of the picture's shorter side, centred on the outline. */
  feather: number;
  /** How fully the mask's values apply inside it, 0 to 1. */
  amount: number;
  /** Apply the values outside the shape instead of inside it. */
  invert: boolean;
  /** Left out of the drawing, but kept. */
  off: boolean;
  /** The settings this mask changes; the rest follow the drawing's. */
  values: Partial<Record<MaskKey, number>>;
  /** The block the shape asks zoning to put here. */
  zone?: Zone;
  /** Rules for types of component inside it, over the drawing's own. */
  rules?: PartRule[];
  tint?: SourceTint;
  /**
   * A seed of its own for the parts inside it, 1–`SEED_MAX`: where the mask applies at least half,
   * the layout draws its choices from this rather than the drawing's seed, so the parts there are
   * chosen again while the rest of the board stays as it was.
   */
  seed?: number;
};

/** Widest feather, as a share of the picture's shorter side. */
export const FEATHER_MAX = 0.5;
/** Most corners a polygon may have. */
export const POLYGON_MAX = 64;
/** Most masks a drawing keeps. */
export const MASKS_MAX = 24;

/** The range of each mask key, as the panel's sliders have them. */
export const MASK_RANGE: Record<MaskKey, [number, number]> = {
  imageLight: [-1, 1],
  imageContrast: [0.5, 2],
  likeness: [0, 1],
  imageHatching: [0, 1],
  // Above one keeps nothing blank: Preserve empty space off.
  imageHighlight: [0, 2],
  mixBare: [-1, 1],
  mixPour: [-1, 1],
  mixTraces: [-1, 1],
  mixPassives: [-1, 1],
  mixLogic: [-1, 1],
  mixCore: [-1, 1],
  mixPower: [-1, 1],
  era: [0, 1],
  density: [-1, 1],
  smallParts: [0, 2],
  mediumParts: [0, 2],
  largeParts: [0, 2],
  routing: [0, 12],
  contours: [0, 1],
  buses: [0, 1],
  heightScale: [0.25, 3],
  pour: [0, 1],
  silkscreen: [0, 1],
  designators: [0, 1],
  heatsinks: [0, 1],
  leads: [0, 1],
  topHatch: [0, 1],
  shadeWalls: [0, 1],
  humanize: [0, 1],
};

/** Highlight cutoff the drawing stands for where Preserve empty space is off: nothing kept blank. */
export const NO_SPACE = 2;

/** The value a key has outside every mask. Preserve empty space off is a cutoff nothing reaches. */
export function mainValue(set: Settings, key: MaskKey): number {
  if (key === 'imageHighlight') return set.imagePreserveSpace ? set.imageHighlight : NO_SPACE;
  const v = set[key];
  return typeof v === 'boolean' ? Number(v) : v;
}

export const isSwitch = (k: MaskKey): k is MaskSwitch => (MASK_SWITCHES as readonly MaskKey[]).includes(k);

/** Masks that take part in the drawing. */
export const activeMasks = (masks: readonly ImageMask[] | undefined) => (masks ?? []).filter((m) => !m.off && m.amount > 0 && (steers(m) || (m.tint?.amount ?? 0) > 0));
/** Whether a mask changes the layout or the drawing: a block, settings, rules or a seed. */
const steers = (m: ImageMask) => !!m.zone || Object.keys(m.values).length > 0 || !!m.rules?.length || !!m.seed;

/** A cache key for the masks that change `keys`, with their blocks, rules for components and seeds too when `zones` is set: all three steer the layout. */
export function masksKey(masks: readonly ImageMask[] | undefined, keys: readonly MaskKey[], zones = false): string {
  const out: unknown[] = [];
  for (const m of activeMasks(masks)) {
    const values = keys.filter((k) => m.values[k] !== undefined).map((k) => [k, m.values[k]]);
    const zone = zones ? m.zone : undefined;
    const rules = zones && m.rules?.length ? m.rules : undefined;
    const seed = zones ? m.seed : undefined;
    if (values.length || zone || rules || seed) out.push([m.shape, m.pts, m.angle, m.round, m.feather, m.amount, m.invert, values, zone, rules, seed]);
  }
  return out.length ? JSON.stringify(out) : '';
}

/** Points of a full ellipse outline. */
const ELLIPSE_STEPS = 96;
/** Points of each rounded corner. */
const CORNER_STEPS = 10;

/** A polygon with each corner rounded by `round` of the shorter of its two sides' halves, as a quadratic curve. */
export function roundCorners(p: readonly number[], round: number): number[] {
  const n = p.length / 2;
  if (round <= 0 || n < 3) return p.slice();
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const ax = p[((i + n - 1) % n) * 2], ay = p[((i + n - 1) % n) * 2 + 1];
    const bx = p[i * 2], by = p[i * 2 + 1];
    const cx = p[((i + 1) % n) * 2], cy = p[((i + 1) % n) * 2 + 1];
    const la = Math.hypot(ax - bx, ay - by), lc = Math.hypot(cx - bx, cy - by);
    const d = Math.min(1, round) * 0.5 * Math.min(la, lc);
    if (d <= 1e-9) {
      out.push(bx, by);
      continue;
    }
    const sx = bx + ((ax - bx) / la) * d, sy = by + ((ay - by) / la) * d;
    const ex = bx + ((cx - bx) / lc) * d, ey = by + ((cy - by) / lc) * d;
    for (let k = 0; k <= CORNER_STEPS; k++) {
      const t = k / CORNER_STEPS, u = 1 - t;
      out.push(u * u * sx + 2 * u * t * bx + t * t * ex, u * u * sy + 2 * u * t * by + t * t * ey);
    }
  }
  return out;
}

/**
 * The corners of a mask's shape before rounding, in picture pixels: an ellipse's outline, a
 * rectangle's four corners, or the polygon's own.
 */
export function maskCorners(m: Pick<ImageMask, 'shape' | 'pts' | 'angle'>, w: number, h: number): number[] {
  if (m.shape === 'polygon') return m.pts.map((v, i) => v * (i % 2 ? h : w));
  const [cx, cy, rx, ry] = m.pts;
  const a = (m.angle * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const X = cx * w, Y = cy * h, RX = rx * w, RY = ry * h;
  const at = (u: number, v: number) => [X + u * cos - v * sin, Y + u * sin + v * cos];
  if (m.shape === 'rect') return [...at(-RX, -RY), ...at(RX, -RY), ...at(RX, RY), ...at(-RX, RY)];
  const out: number[] = [];
  for (let k = 0; k < ELLIPSE_STEPS; k++) {
    const t = (k / ELLIPSE_STEPS) * Math.PI * 2;
    out.push(...at(Math.cos(t) * RX, Math.sin(t) * RY));
  }
  return out;
}

/** A mask's outline in picture pixels, with its corners rounded. */
export function maskOutline(m: ImageMask, w: number, h: number): number[] {
  const corners = maskCorners(m, w, h);
  return m.shape === 'ellipse' ? corners : roundCorners(corners, m.round);
}

/** A mask's outline through `to` (picture pixels to sheet mm, say). */
export function mappedOutline(m: ImageMask, w: number, h: number, to: Affine): number[] {
  const p = maskOutline(m, w, h);
  for (let i = 0; i < p.length; i += 2) [p[i], p[i + 1]] = apply(to, p[i], p[i + 1]);
  return p;
}

/** Signed distance from a point to a closed outline: positive inside. */
function signedDistance(p: readonly number[], x: number, y: number): number {
  let best = Infinity;
  let inside = false;
  const n = p.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const ax = p[j], ay = p[j + 1], bx = p[i], by = p[i + 1];
    if ((by > y) !== (ay > y) && x < ((ax - bx) * (y - by)) / (ay - by) + bx) inside = !inside;
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
    if (d < best) best = d;
  }
  return inside ? Math.sqrt(best) : -Math.sqrt(best);
}

/** How much of a mask applies at a signed distance `sd` from its outline, for a feather `f` wide. */
function falloff(sd: number, f: number): number {
  if (f <= 1e-6) return sd >= 0 ? 1 : 0;
  const t = Math.max(0, Math.min(1, 0.5 + sd / f));
  return t * t * (3 - 2 * t);
}

/** Side of the coarse grid signed distances are found on before they are interpolated, in the grid's units. */
const COARSE = 2;

/**
 * How much of a mask applies on each cell of `grid`, 0 to 1. `toPx` takes the grid's units to
 * picture pixels, where `outline` and `feather` are measured. Signed distances are found on a
 * coarse grid and interpolated, which keeps a sharp edge sharp and costs little.
 */
export function maskWeights(m: Pick<ImageMask, 'amount' | 'invert'>, outline: readonly number[], feather: number, grid: Grid, toPx: Affine): Float32Array {
  const { x0, y0, cell, W, H } = grid;
  const out = new Float32Array(W * H);
  const step = Math.max(cell, COARSE);
  const CW = Math.ceil((W * cell) / step) + 2;
  const CH = Math.ceil((H * cell) / step) + 2;
  // Beyond the outline's box by more than half the feather, a mask is wholly off.
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let i = 0; i < outline.length; i += 2) {
    bx0 = Math.min(bx0, outline[i]); bx1 = Math.max(bx1, outline[i]);
    by0 = Math.min(by0, outline[i + 1]); by1 = Math.max(by1, outline[i + 1]);
  }
  const stepPx = step * Math.max(Math.hypot(toPx[0], toPx[1]), Math.hypot(toPx[2], toPx[3]));
  const reach = feather / 2 + stepPx * 2;
  const far = -(feather + stepPx * 4);
  const sd = new Float32Array(CW * CH);
  for (let j = 0; j < CH; j++) {
    const gy = y0 + (j - 0.5) * step;
    for (let i = 0; i < CW; i++) {
      const [x, y] = apply(toPx, x0 + (i - 0.5) * step, gy);
      sd[j * CW + i] = x < bx0 - reach || x > bx1 + reach || y < by0 - reach || y > by1 + reach ? far : signedDistance(outline, x, y);
    }
  }
  const amount = Math.max(0, Math.min(1, m.amount));
  for (let y = 0; y < H; y++) {
    const fy = ((y + 0.5) * cell) / step + 0.5;
    const j = Math.min(CH - 2, Math.floor(fy)), v = fy - j;
    for (let x = 0; x < W; x++) {
      const fx = ((x + 0.5) * cell) / step + 0.5;
      const i = Math.min(CW - 2, Math.floor(fx)), u = fx - i;
      const k = j * CW + i;
      const d = (sd[k] * (1 - u) + sd[k + 1] * u) * (1 - v) + (sd[k + CW] * (1 - u) + sd[k + CW + 1] * u) * v;
      const w = falloff(d, feather);
      out[y * W + x] = (m.invert ? 1 - w : w) * amount;
    }
  }
  return out;
}

/** A block asked for, and how strongly on each cell of the field's grid. `firm` ones (pins) override masks. */
export type ZoneLayer = { zone: number; weights: Float32Array; firm: boolean };

/** A block asked for over a circle of the picture, as a pin asks for one: centre and radius in fractions of the picture's shorter side. */
export type ZoneCircle = { zone: Zone; x: number; y: number; r: number; feather: number };

/**
 * The settings that vary over the board or the sheet, on a grid: each key the masks change has
 * its value on every cell, mixed from the drawing's value through each mask in turn. Keys no mask
 * changes have none, and read as the drawing's own. `toPx` takes the grid's units to picture pixels.
 */
export class MaskField {
  private readonly fields = new Map<MaskKey, Float32Array | null>();
  private readonly weights: { mask: ImageMask; w: Float32Array }[];
  /** Blocks asked for, in stacking order: masks' first, then pins'. */
  readonly zones: ZoneLayer[];

  constructor(masks: readonly ImageMask[], private readonly set: Settings, readonly grid: Grid, toPx: Affine, picture: { w: number; h: number }, circles: readonly ZoneCircle[] = []) {
    const short = Math.min(picture.w, picture.h);
    this.weights = activeMasks(masks).filter(steers).map((mask) => ({
      mask,
      w: maskWeights(mask, maskOutline(mask, picture.w, picture.h), Math.max(0, Math.min(FEATHER_MAX, mask.feather)) * short, grid, toPx),
    }));
    this.zones = this.weights.flatMap(({ mask, w }) => (mask.zone ? [{ zone: ZONES.indexOf(mask.zone), weights: w, firm: false }] : []));
    for (const c of circles) {
      const disc: ImageMask = { id: '', shape: 'ellipse', pts: [c.x, c.y, (c.r * short) / picture.w, (c.r * short) / picture.h], angle: 0, round: 0, feather: c.feather, amount: 1, invert: false, off: false, values: {} };
      this.zones.push({ zone: ZONES.indexOf(c.zone), weights: maskWeights(disc, maskOutline(disc, picture.w, picture.h), c.feather * short, grid, toPx), firm: true });
    }
  }

  /** Whether any mask changes `key`. */
  varies(key: MaskKey): boolean {
    return this.weights.some((m) => m.mask.values[key] !== undefined);
  }

  /** Whether any mask gives its area a seed of its own. */
  get seeded(): boolean {
    return this.weights.some((m) => m.mask.seed);
  }

  /** The seed of the last mask with one that applies at least half at a position, or undefined where the drawing's holds. */
  seedAt(x: number, y: number): number | undefined {
    let out: number | undefined;
    let c = -1;
    for (const { mask, w } of this.weights) {
      if (!mask.seed) continue;
      if (c < 0) c = this.cell(x, y);
      if (w[c] >= 0.5) out = mask.seed;
    }
    return out;
  }

  /** The types of component some mask has a rule for. */
  ruleTypes(): Set<ComponentTypeId> {
    return new Set(this.weights.flatMap(({ mask }) => (mask.rules ?? []).map((r) => r.type)));
  }

  /** A type's rule at a position: `base`, the drawing's, mixed towards each mask's rule for it in turn. */
  rule(t: ComponentTypeId, base: RuleValues, x: number, y: number): RuleValues {
    let out = base;
    let c = -1;
    for (const { mask, w } of this.weights) {
      const r = mask.rules?.find((o) => o.type === t);
      if (!r) continue;
      if (c < 0) c = this.cell(x, y);
      const k = w[c];
      if (k <= 0) continue;
      // A turn mixes like the others where both set one; where only one does, the nearer side of the feather wins.
      const turn = r.turn === undefined ? out.turn : out.turn === undefined ? (k >= 0.5 ? r.turn : undefined) : out.turn + k * (r.turn - out.turn);
      out = { chance: out.chance + k * (r.chance - out.chance), least: out.least + k * (r.least - out.least), most: out.most + k * (r.most - out.most), ...(turn === undefined ? {} : { turn }) };
    }
    return out;
  }

  /** The highest likelihood a mask gives a type where it applies in full, against `own`, the drawing's. */
  rulePeak(t: ComponentTypeId, own: number): number {
    let top = own;
    for (const { mask } of this.weights) {
      const r = mask.rules?.find((o) => o.type === t);
      if (r) top = Math.max(top, own + Math.min(1, mask.amount) * (r.chance - own));
    }
    return top;
  }

  /** The value of `key` on every cell, or null where no mask changes it. */
  field(key: MaskKey): Float32Array | null {
    if (this.fields.has(key)) return this.fields.get(key)!;
    let out: Float32Array | null = null;
    for (const { mask, w } of this.weights) {
      const v = mask.values[key];
      if (v === undefined) continue;
      out ??= new Float32Array(w.length).fill(mainValue(this.set, key));
      for (let i = 0; i < w.length; i++) if (w[i] > 0) out[i] += w[i] * (v - out[i]);
    }
    this.fields.set(key, out);
    return out;
  }

  /** The grid cell holding a position, clamped to the grid. */
  private cell(x: number, y: number): number {
    const { x0, y0, cell, W, H } = this.grid;
    const i = Math.max(0, Math.min(W - 1, Math.floor((x - x0) / cell)));
    const j = Math.max(0, Math.min(H - 1, Math.floor((y - y0) / cell)));
    return j * W + i;
  }

  /** The value of `key` at a position in the grid's units: the nearest cell's, or the drawing's where no mask changes it. */
  at(key: MaskKey, x: number, y: number): number {
    const f = this.field(key);
    return f ? f[this.cell(x, y)] : mainValue(this.set, key);
  }

  /** Whether a switch is on at a position: the nearer side of a feather wins. */
  on(key: MaskSwitch, x: number, y: number): boolean {
    return this.at(key, x, y) >= 0.5;
  }

  /** How strongly a block layer covers a position, 0 to 1. */
  zoneAt(layer: ZoneLayer, x: number, y: number): number {
    return layer.weights[this.cell(x, y)];
  }

  /** The largest value `key` takes anywhere, the drawing's own included. */
  peak(key: MaskKey): number {
    const f = this.field(key);
    let top = mainValue(this.set, key);
    if (f) for (let i = 0; i < f.length; i++) if (f[i] > top) top = f[i];
    return top;
  }

  /** The drawing's settings with every key the masks change set to its value at a position. */
  settingsAt(x: number, y: number, keys: readonly MaskKey[] = MASK_KEYS): Settings {
    let out: Settings | null = null;
    for (const key of keys) {
      if (!this.varies(key)) continue;
      out ??= { ...this.set };
      const v = this.at(key, x, y);
      if (isSwitch(key)) (out as Record<MaskSwitch, boolean>)[key] = v >= 0.5;
      else if (key === 'imageHighlight') {
        out.imagePreserveSpace = v <= 1;
        if (v <= 1) out.imageHighlight = v;
      } else (out as Record<MaskKey, number | boolean>)[key] = v;
    }
    return out ?? this.set;
  }
}

/** A new mask's id, unique among `masks`. */
export function newMaskId(masks: readonly ImageMask[]): string {
  let n = masks.length + 1;
  while (masks.some((m) => m.id === `m${n}`)) n++;
  return `m${n}`;
}

/** A new mask centred in the visible rectangle in picture pixels, or in the whole picture. */
export function newMask(shape: MaskShape, masks: readonly ImageMask[], w: number, h: number, visible: readonly [number, number, number, number] = [0, 0, w, h]): ImageMask {
  const [left, top, right, bottom] = visible;
  const x = (left + right) / (2 * w), y = (top + bottom) / (2 * h);
  const short = Math.min(right - left, bottom - top);
  const r = 0.2 * short;
  const rx = r / w, ry = r / h;
  const pts = shape === 'polygon'
    ? [x - rx, y - ry * 0.8, x + rx * 0.9, y - ry, x + rx, y + ry * 0.7, x - rx * 0.7, y + ry]
    : [x, y, rx, ry];
  const feather = 0.08 * (short / Math.min(w, h));
  return { id: newMaskId(masks), shape, pts, angle: 0, round: 0, feather, amount: 1, invert: false, off: false, values: {} };
}

/** How far a copy is nudged from its original, as a share of the picture's shorter side, so it shows. */
const COPY_NUDGE = 0.03;

/** A copy of a mask with an id of its own, nudged down and right on a picture `w` × `h` pixels. */
export function duplicateMask(m: ImageMask, masks: readonly ImageMask[], w: number, h: number): ImageMask {
  const dx = (COPY_NUDGE * Math.min(w, h)) / w, dy = (COPY_NUDGE * Math.min(w, h)) / h;
  const pts = m.shape === 'polygon' ? m.pts.map((v, i) => v + (i % 2 ? dy : dx)) : [m.pts[0] + dx, m.pts[1] + dy, m.pts[2], m.pts[3]];
  return { ...m, id: newMaskId(masks), pts, values: { ...m.values } };
}

/** A mask mirrored across the picture's middle: left for right (`x`) or top for bottom (`y`). */
export function mirrorMask(m: ImageMask, axis: 'x' | 'y'): ImageMask {
  const flip = axis === 'x' ? 0 : 1;
  const pts = m.shape === 'polygon' ? m.pts.map((v, i) => (i % 2 === flip ? 1 - v : v)) : m.pts.map((v, i) => (i === flip ? 1 - v : v));
  // A mirror turns the other way; −0 is kept out of storage.
  return { ...m, pts, angle: m.angle ? -m.angle : 0 };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: unknown, lo: number, hi: number, def: number) => (finite(v) ? Math.max(lo, Math.min(hi, v)) : def);

/** Masks from storage or a link: known shapes, numbers in range, known keys only. Anything broken is dropped. */
export function validMasks(raw: unknown): ImageMask[] {
  if (!Array.isArray(raw)) return [];
  const out: ImageMask[] = [];
  for (const m of raw.slice(0, MASKS_MAX)) {
    if (!m || typeof m !== 'object') continue;
    const r = m as Record<string, unknown>;
    const shape = r.shape === 'ellipse' || r.shape === 'rect' || r.shape === 'polygon' ? r.shape : null;
    if (!shape || !Array.isArray(r.pts) || !r.pts.every(finite)) continue;
    const pts = (r.pts as number[]).map((v) => Math.max(-2, Math.min(3, v)));
    if (shape === 'polygon' ? pts.length < 6 || pts.length % 2 || pts.length > POLYGON_MAX * 2 : pts.length !== 4) continue;
    if (shape !== 'polygon') {
      pts[2] = Math.max(0.002, Math.abs(pts[2]));
      pts[3] = Math.max(0.002, Math.abs(pts[3]));
    }
    const values: ImageMask['values'] = {};
    if (r.values && typeof r.values === 'object') {
      for (const k of MASK_KEYS) {
        const v = (r.values as Record<string, unknown>)[k];
        if (!finite(v)) continue;
        values[k] = isSwitch(k) ? Number(v >= 0.5) : Math.max(MASK_RANGE[k][0], Math.min(MASK_RANGE[k][1], v));
      }
    }
    const id = typeof r.id === 'string' && /^[a-z0-9]{1,12}$/.test(r.id) && !out.some((o) => o.id === r.id) ? r.id : newMaskId(out);
    const tint = r.tint as Partial<SourceTint> | null | undefined;
    const rules = validRules(r.rules);
    out.push({
      ...(rules.length ? { rules } : {}),
      ...(finite(r.seed) && r.seed >= 1 ? { seed: Math.min(SEED_MAX, Math.round(r.seed)) } : {}),
      ...(typeof r.zone === 'string' && (ZONES as readonly string[]).includes(r.zone) ? { zone: r.zone as Zone } : {}),
      ...(tint && typeof tint.colour === 'string' && /^#[\da-f]{6}$/i.test(tint.colour) ? {
        tint: { colour: tint.colour, mode: TINT_MODES.find((mode) => mode === tint.mode) ?? 'Colour', amount: clamp(tint.amount, 0, 1, 0.5) },
      } : {}),
      id,
      shape,
      pts,
      angle: clamp(r.angle, -360, 360, 0),
      round: clamp(r.round, 0, 1, 0),
      feather: clamp(r.feather, 0, FEATHER_MAX, 0.08),
      amount: clamp(r.amount, 0, 1, 1),
      invert: r.invert === true,
      off: r.off === true,
      values,
    });
  }
  return out;
}
