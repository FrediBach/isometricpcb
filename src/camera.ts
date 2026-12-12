import { layout, panelCount, panelOrigin, viewZoom, type Layout } from './panels';
import { mmPerUnit, type Settings, type SheetView } from './settings';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The pen width level-of-detail sizes are tuned for, mm. A broader pen sheds detail sooner. */
export const REF_NIB = 0.35;

/**
 * An orthographic camera looking down at the board.
 * World: board millimetres, x along the board, y across it, z up from its top face.
 * Sheet: millimetres, y down. Depth grows away from the viewer, in board millimetres.
 */
export class Camera {
  readonly sb: number;
  readonly cb: number;
  readonly sa: number;
  readonly ca: number;
  /** Sheet mm per board mm. */
  readonly s: number;
  /**
   * Sheet mm per board mm as level of detail sees it: scaled up by the Detail setting and down by
   * a pen broader than `REF_NIB`. Compare level-of-detail thresholds against this (or use `size()`
   * and `src/lod.ts`), never against `s`.
   */
  readonly lod: number;
  /** The detail in force: above 1 draws hatching closer and keeps smaller things. */
  readonly detail: number;
  /** Pen width, mm. */
  readonly nib: number;
  readonly cx: number;
  readonly cy: number;
  /**
   * Depth added to everything this camera projects: 0 for the main board, and for a deck's camera
   * (`deck()`) the depth of the deck's origin, so its frame and the main board's share one buffer.
   */
  readonly d0: number = 0;
  /** Where this camera's frame lies in the main board's: its origin's x, y and height, mm. Zero but for a deck's camera. */
  readonly origin: readonly [number, number, number] = [0, 0, 0];
  /** Drawing area on the sheet, [x0, y0, x1, y1] in mm. Over a set of sheets, the area from the first sheet's to the last one's, gaps included. */
  readonly rect: [number, number, number, number];
  /** The sheet in mm; over a set of sheets, the whole wall they make (`layout.wall`). */
  readonly sheet: [number, number];
  /** How the drawing is split over sheets (one for a single sheet). */
  readonly layout: Layout;
  /** Each sheet's drawing area on the wall, [x0, y0, x1, y1] in mm; just `rect` for a single sheet. */
  readonly panels: [number, number, number, number][];
  /** Each sheet's margin, mm, and the deeper margin below it for map notes. */
  readonly margins: [side: number, foot: number];

  /**
   * In `views` mode the camera draws one sheet, as the layout sees it. `at`, a point on the board's
   * top face, is put in the middle of the drawing area instead of the board's centre: one of the
   * views, whose own zoom `set` carries (see `src/views.ts`).
   */
  constructor(set: Pick<Settings, 'bearing' | 'tilt' | 'zoom' | 'sheet' | 'landscape' | 'margin'> & Partial<Pick<Settings, 'detail' | 'penWidth' | 'panelCols' | 'panelRows' | 'panelGap' | 'panelMode'>>, at?: [number, number]) {
    const b = (set.bearing * Math.PI) / 180;
    const a = (set.tilt * Math.PI) / 180;
    this.sb = Math.sin(b);
    this.cb = Math.cos(b);
    this.sa = Math.sin(a);
    this.ca = Math.cos(a);
    this.s = mmPerUnit(set);
    this.detail = clamp(set.detail ?? 1, 0.25, 2);
    this.nib = clamp(set.penWidth ?? REF_NIB, 0.1, 2);
    this.lod = (this.s * this.detail * REF_NIB) / this.nib;
    this.layout = layout(set.panelMode === 'views' ? { ...set, panelMode: 'tiles', panelCols: 1, panelRows: 1 } : set);
    this.sheet = this.layout.wall;
    const [w, h] = this.layout.sheet;
    const m = Math.min(set.margin, w / 2 - 10, h / 2 - 10);
    // A deeper margin below for the notes, as in a drawing's title strip. It is kept with or without them,
    // so turning the notes off never moves or rescales the drawing. The board stays centred in the drawing.
    const foot = Math.min(clamp(m * 0.7, 8, 22), h / 2 - 10 - m);
    this.margins = [m, Math.max(0, foot)];
    // Every sheet of a set has the same margins, as identical frames would.
    const [W, H] = this.sheet;
    this.rect = [m, m, W - m, H - m - Math.max(0, foot)];
    this.panels = panelCount(this.layout) === 1 ? [this.rect] : Array.from({ length: panelCount(this.layout) }, (_, i) => {
      const [ox, oy] = panelOrigin(this.layout, i);
      return [ox + m, oy + m, ox + w - m, oy + h - m - Math.max(0, foot)];
    });
    this.cx = W / 2;
    this.cy = (this.rect[1] + this.rect[3]) / 2;
    if (at) {
      // Move the centre so the board point lands in the middle; sx, sy, ground and depth stay consistent.
      const [x, y] = at;
      this.cx -= (x * this.cb - y * this.sb) * this.s;
      this.cy += (x * this.sb + y * this.cb) * this.sa * this.s;
    }
  }

  /**
   * The same camera with the drawing moved `dy` sheet mm down the sheet: room above the board for
   * a stack of decks, so the board and its tower stand in the middle of the drawing area.
   */
  lowered(dy: number): Camera {
    const out = Object.create(Camera.prototype) as Camera;
    Object.assign(out, this, { cy: this.cy + dy });
    return out;
  }

  /**
   * A hatch or texture spacing on paper, mm, closed up or opened out by the detail setting and
   * opened out for a broad pen, so the tone stays the same whatever pen draws it.
   */
  gap(mm: number): number {
    return (mm * this.nib) / (REF_NIB * this.detail);
  }

  /** A tone hatch spacing on paper (shadows, shaded walls), mm: opened out for a broad pen, but not changed by Detail. */
  tone(mm: number): number {
    return (mm * this.nib) / REF_NIB;
  }

  /** How big `m` board mm is on paper for level of detail: mm at Detail 1 with the reference pen. */
  size(m: number): number {
    return m * this.lod;
  }

  sx(x: number, y: number): number {
    return this.cx + (x * this.cb - y * this.sb) * this.s;
  }

  sy(x: number, y: number, z: number): number {
    return this.cy - ((x * this.sb + y * this.cb) * this.sa + z * this.ca) * this.s;
  }

  depth(x: number, y: number, z: number): number {
    return (x * this.sb + y * this.cb) * this.ca - z * this.sa + this.d0;
  }

  /**
   * The camera for a deck: the same view of a frame whose origin stands at (ox, oy) on the main
   * board and `z` over its top face, drawn mm. The view is orthographic, so this only moves the
   * sheet's centre and adds to depth; `sx`, `sy`, `depth`, `ground`, `groundDepth`, `footprint`
   * and `region` then work in the deck's own frame. Offsets add up: a deck camera's deck is
   * placed in the main board's frame, not its parent's.
   */
  deck(ox: number, oy: number, z: number): Camera {
    const [x0, y0, z0] = this.origin;
    const x = ox - x0, y = oy - y0, h = z - z0;
    const along = x * this.sb + y * this.cb;
    const out = Object.create(Camera.prototype) as Camera;
    Object.assign(out, this, {
      cx: this.cx + (x * this.cb - y * this.sb) * this.s,
      cy: this.cy - (along * this.sa + h * this.ca) * this.s,
      d0: this.d0 + along * this.ca - h * this.sa,
      origin: [ox, oy, z],
    });
    return out;
  }

  /** The point on the board's top face (z = 0) under a sheet position. */
  ground(sx: number, sy: number): [number, number] {
    const xr = (sx - this.cx) / this.s;
    const yr = -(sy - this.cy) / (this.s * this.sa);
    return [xr * this.cb + yr * this.sb, -xr * this.sb + yr * this.cb];
  }

  /** The printable panel containing a ground point, or -1 in a margin, gap or beyond the wall. */
  panelAtGround(x: number, y: number): number {
    const sx = this.sx(x, y), sy = this.sy(x, y, 0);
    return this.panels.findIndex(([left, top, right, bottom]) => sx >= left && sx <= right && sy >= top && sy <= bottom);
  }

  /** Depth of the board's top face seen at sheet row sy. */
  groundDepth(sy: number): number {
    return (-(sy - this.cy) / (this.s * this.sa)) * this.ca + this.d0;
  }

  /** Board direction pointing up the sheet (away from the viewer). */
  get up(): [number, number] {
    return [this.sb, this.cb];
  }

  /** The quadrilateral of the board plane that shows inside the drawing area, in board mm. */
  footprint(): [number, number][] {
    const [x0, y0, x1, y1] = this.rect;
    return [this.ground(x0, y0), this.ground(x1, y0), this.ground(x1, y1), this.ground(x0, y1)];
  }

  /**
   * Bounding box of the board plane that can show in the drawing area, including tall parts
   * standing in front of the bottom edge. [minX, minY, maxX, maxY] in board mm.
   */
  region(maxHeight: number): [number, number, number, number] {
    const pts = this.footprint();
    const reach = (maxHeight * this.ca) / this.sa;
    const [ux, uy] = this.up;
    for (const [x, y] of pts.slice(2)) pts.push([x - ux * reach, y - uy * reach]);
    const pad = 4;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  }
}

/**
 * Where a view (`views` mode) puts the 1× drawing on its own sheet: a point at (x, y) sheet mm in
 * the 1× drawing `base` lands at (k x + dx, k y + dy); `at` is the board point in its middle.
 */
export function viewMap(base: Camera, v: SheetView): { k: number; dx: number; dy: number; at: [number, number] } {
  const [x0, y0, x1, y1] = base.rect;
  const px = x0 + v.x * (x1 - x0), py = y0 + v.y * (y1 - y0);
  const k = viewZoom(v);
  return { k, dx: base.cx - k * px, dy: base.cy - k * py, at: base.ground(px, py) };
}
