/**
 * Where the picture lies, as maps between its pixels, the sheet and the board. Laid on the board,
 * the picture is seen in the drawing's perspective; past the board's edge it lies flat on the
 * sheet. The camera is orthographic, so either way each map is affine. Masks and pins are kept
 * in fractions of the picture, and these maps take them to wherever they are needed. This module
 * draws nothing: the interface uses it too, to show and edit masks and pins over the preview.
 */
import type { Camera } from './camera';
import { fitImage, type Placed } from './image-fit';
import type { Settings } from './settings';

/** An affine map of the plane: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number];

/** A point through an affine map. */
export function apply(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** The map that undoes `m`. */
export function invert(m: Affine): Affine {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c || 1e-12;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** `second` after `first`. */
export function compose(second: Affine, first: Affine): Affine {
  const [a, b, c, d, e, f] = first;
  const [A, B, C, D, E, F] = second;
  return [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
}

/** How much `m` stretches lengths, on average over directions. */
export const scaleOf = (m: Affine) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/** The affine map a function makes, measured at three points. Exact for any affine function. */
function measured(fn: (x: number, y: number) => [number, number]): Affine {
  const [e, f] = fn(0, 0);
  const [x1, y1] = fn(1, 0);
  const [x2, y2] = fn(0, 1);
  return [x1 - e, y1 - f, x2 - e, y2 - f, e, f];
}

/** Board millimetres to sheet millimetres for a point on the top face. */
export function boardProjection(cam: Camera): Affine {
  return measured((x, y) => [cam.sx(x, y), cam.sy(x, y, 0)]);
}

/**
 * Where a picture `w` × `h` pixels lies. Board millimetres have y up, as everywhere in the
 * drawing code; picture pixels and sheet millimetres have y down.
 */
export type PictureMap = {
  w: number;
  h: number;
  /** Picture pixels to sheet mm, and back. */
  toSheet: Affine;
  toPicture: Affine;
  /** Board mm (on its top face) to picture pixels, and back. */
  fromBoard: Affine;
  toBoard: Affine;
  /** The board's half length and width when its edge is in view, for pins that keep to it; null when the board runs past the drawing. */
  edge: [number, number] | null;
  /** The part of the picture that shows, on the board or in the drawing area: [x0, y0, x1, y1] in picture pixels. */
  visible: [number, number, number, number];
};

/**
 * Where the picture lies for a camera and a board of half sizes `size`: on the board's top face,
 * Filled or Fitted to it, with its edge in view; flat on the drawing area without.
 */
export function pictureMap(cam: Camera, set: Pick<Settings, 'boardEdge' | 'imageFit' | 'imageFocus'>, pic: { w: number; h: number }, size: [number, number]): PictureMap {
  const [hw, hh] = size;
  const boardToSheet = boardProjection(cam);
  let toSheet: Affine;
  if (set.boardEdge) {
    // On the board: its top along the board's far (+y) edge, pixels down the board's −y.
    const p: Placed = fitImage([-hw, -hh, hw, hh], pic.w, pic.h, set.imageFit, set.imageFocus);
    const toBoard: Affine = [1 / p.ppm, 0, 0, -1 / p.ppm, p.x, -p.y];
    toSheet = compose(boardToSheet, toBoard);
  } else {
    const p = fitImage(cam.rect, pic.w, pic.h, set.imageFit, set.imageFocus);
    toSheet = [1 / p.ppm, 0, 0, 1 / p.ppm, p.x, p.y];
  }
  const toPicture = invert(toSheet);
  const fromBoard = compose(toPicture, boardToSheet);
  // What shows: the board's corners, or the drawing area's, in picture pixels, within the picture.
  const [rx0, ry0, rx1, ry1] = cam.rect;
  const corners = set.boardEdge
    ? [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => apply(fromBoard, x, y))
    : [[rx0, ry0], [rx1, ry0], [rx1, ry1], [rx0, ry1]].map(([x, y]) => apply(toPicture, x, y));
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const visible: [number, number, number, number] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys)), Math.min(pic.w, Math.max(...xs)), Math.min(pic.h, Math.max(...ys))];
  return { w: pic.w, h: pic.h, toSheet, toPicture, fromBoard, toBoard: invert(fromBoard), edge: set.boardEdge ? [hw, hh] : null, visible };
}
