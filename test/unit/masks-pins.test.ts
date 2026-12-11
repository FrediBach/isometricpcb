/**
 * Masks and pins: what survives a link, how a mask's settings spread over its grid, how a tint
 * colours the picture, and what pins put on the board. The layout rules with masks and pins on
 * are checked with the rest in layout-steered.test.ts.
 */
import { describe, expect, test } from 'vitest';
import { boardAspect, boardSize, cellAt, POUR, POWER, TRACES } from '@/board';
import { Camera } from '@/camera';
import { pictureMap, type Affine } from '@/image-map';
import { MaskField, masksKey, newMask, validMasks, type ImageMask } from '@/image-masks';
import { newPin, pinsKey, placePins, validPins, type ImagePin } from '@/image-pins';
import { readImage } from '@/image-read';
import { tintPicture } from '@/image-tint';
import { boardScene } from '@/scene';
import { REFERENCE_SETTINGS, type Settings } from '@/settings';
import { planBoard } from '@/zones';
import { PICTURES } from '../support/pictures';

const SAME: Affine = [1, 0, 0, 1, 0, 0];

const disc = (values: ImageMask['values'], more: Partial<ImageMask> = {}): ImageMask => ({
  ...newMask('ellipse', [], 100, 100),
  pts: [0.5, 0.5, 0.2, 0.2],
  feather: 0,
  values,
  ...more,
});

describe('links', () => {
  test('masks keep what is valid and drop the rest', () => {
    const ok = disc({ density: 0.8, bogus: 3 } as ImageMask['values']);
    const masks = validMasks([ok, null, { shape: 'star', pts: [0, 0, 1, 1] }, { ...ok, pts: [0, 0, 1] }, { ...ok, shape: 'polygon', pts: [0, 0, 1, 0] }]);
    expect(masks).toHaveLength(1);
    expect(masks[0].values).toEqual({ density: 0.8 });
    expect(validMasks('nonsense')).toEqual([]);
  });

  test('pins keep their kind and place, and get a fresh id where theirs is taken', () => {
    const a = newPin('header', [], 0.2, 0.3);
    const pins = validPins([a, { ...a, x: 0.7 }, { kind: 'warp-drive', x: 0.5, y: 0.5 }, { kind: 'usbc', x: 'left', y: 0 }]);
    expect(pins.map((p) => p.kind)).toEqual(['header', 'header']);
    expect(new Set(pins.map((p) => p.id)).size).toBe(2);
    expect(pins[1].x).toBe(0.7);
  });

  test('a mask or pin that is off changes no cache key', () => {
    const m = disc({ density: 1 });
    expect(masksKey([{ ...m, off: true }], ['density'])).toBe(masksKey([], ['density']));
    const p = newPin('header', []);
    expect(pinsKey([{ ...p, off: true }])).toBe(pinsKey([]));
  });
});

describe('mask field', () => {
  const set: Settings = structuredClone(REFERENCE_SETTINGS);
  const grid = { x0: 0, y0: 0, cell: 1, W: 100, H: 100 };

  test('routing uses the current highlight cutoff outside a preserve-space mask', () => {
    const pic = PICTURES.gradient();
    const settings = { ...set, era: 0, routing: 1, pour: false, imagePreserveSpace: false, imageMasks: [disc({ imageHighlight: 0.5 })] };
    const first = boardScene(pic, settings);
    const preserved = boardScene(pic, { ...settings, imagePreserveSpace: true, imageHighlight: 0.8 });
    expect(first.masks!.sheet!.field('imageHighlight')![0]).toBe(2);
    expect(preserved.masks!.sheet!.field('imageHighlight')![0]).toBeCloseTo(0.8);
    expect(preserved.board).not.toBe(first.board);
    const moved = boardScene(pic, { ...settings, imagePreserveSpace: true, imageHighlight: 0.8, imageMasks: [disc({ imageHighlight: 0.1 })] });
    expect(moved.board).not.toBe(preserved.board);
  });

  test('a mask sets its value inside and leaves the drawing’s outside', () => {
    const f = new MaskField([disc({ density: 1 })], set, grid, SAME, { w: 100, h: 100 });
    expect(f.varies('density')).toBe(true);
    expect(f.varies('era')).toBe(false);
    expect(f.at('density', 50, 50)).toBeCloseTo(1);
    expect(f.at('density', 5, 5)).toBeCloseTo(set.density);
    expect(f.at('era', 50, 50)).toBe(set.era);
  });

  test('inverted, a mask applies outside; at half amount, half way', () => {
    const out = new MaskField([disc({ density: 1 }, { invert: true })], set, grid, SAME, { w: 100, h: 100 });
    expect(out.at('density', 50, 50)).toBeCloseTo(set.density);
    expect(out.at('density', 5, 5)).toBeCloseTo(1);
    const half = new MaskField([disc({ density: 1 }, { amount: 0.5 })], set, grid, SAME, { w: 100, h: 100 });
    expect(half.at('density', 50, 50)).toBeCloseTo((set.density + 1) / 2);
  });

  test('a feather fades the value across the outline', () => {
    const f = new MaskField([disc({ density: 1 }, { feather: 0.2 })], set, grid, SAME, { w: 100, h: 100 });
    const edge = f.at('density', 70, 50);
    expect(edge).toBeGreaterThan(set.density + 0.1 * (1 - set.density));
    expect(edge).toBeLessThan(1 - 0.1 * (1 - set.density));
  });

  test('a switch is on where the nearer side says so', () => {
    const f = new MaskField([disc({ pour: 0 })], { ...set, pour: true }, grid, SAME, { w: 100, h: 100 });
    expect(f.on('pour', 50, 50)).toBe(false);
    expect(f.on('pour', 5, 5)).toBe(true);
  });

  test('the plan remembers explicit block requests through overlapping masks and pins', () => {
    const field = new MaskField([
      { ...disc({}), shape: 'rect', pts: [0.5, 0.5, 0.4, 0.4], zone: 'pour' },
      { ...disc({}), zone: 'traces' },
      { ...disc({}), shape: 'rect', pts: [0.03, 0.5, 0.03, 0.4], zone: 'pour', amount: 0.4 },
    ], set, { ...grid, x0: -50, y0: -50 }, [1, 0, 0, 1, 50, 50], { w: 100, h: 100 },
    [{ zone: 'power', x: 0.5, y: 0.5, r: 0.08, feather: 0 }]);
    const cam = new Camera(set);
    const plan = planBoard(50, 50, cam, readImage(PICTURES.gradient(), set, cam.rect), set, false, field);
    const asked = (x: number) => plan.asked![cellAt(plan, x, 0)];
    expect(asked(-47)).toBe(-1);
    expect(asked(-30)).toBe(POUR);
    expect(asked(-14)).toBe(TRACES);
    expect(asked(0)).toBe(POWER);
  });
});

describe('tint', () => {
  test('colours the picture inside the mask only', () => {
    const pic = PICTURES.gradient();
    const m = disc({}, { tint: { colour: '#ff0000', mode: 'Normal', amount: 1 } });
    const out = tintPicture(pic, [m]);
    const at = (p: typeof pic, u: number, v: number) => {
      const k = (Math.floor(v * p.h) * p.w + Math.floor(u * p.w)) * 4;
      return [p.rgba[k], p.rgba[k + 1], p.rgba[k + 2]];
    };
    expect(at(out, 0.5, 0.5)).toEqual([255, 0, 0]);
    expect(at(out, 0.05, 0.05)).toEqual(at(pic, 0.05, 0.05));
    expect(tintPicture(pic, [])).toBe(pic);
  });
});

describe('pins on a board', () => {
  const pic = PICTURES.landscape();
  const pins: ImagePin[] = [
    newPin('header', [], 0.3, 0.4),
    { ...newPin('usbc', [], 0, 0.5), id: 'p2' },
    { ...newPin('hole', [], 0.8, 0.2), id: 'p3' },
    { ...newPin('logic', [], 0.7, 0.7), id: 'p4' },
    { ...newPin('display', [], 0.5, 0.5), id: 'p5', off: true },
  ];
  const set: Settings = { ...structuredClone(REFERENCE_SETTINGS), image: pic.id, imageName: pic.name, imagePins: pins };
  const { board } = boardScene(pic, set);
  const cam = new Camera(set);
  const placed = placePins(pins, pictureMap(cam, set, pic, boardSize(cam, set, boardAspect(pic))));

  test('every pin that is on has an outcome, and one that is off has none', () => {
    expect(Object.keys(board.pins ?? {}).sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(board.pins!.p1).toBe(true);
    expect(board.pins!.p2).toBe(true);
  });

  test('a part pin puts its part near the pin', () => {
    const at = placed.find((p) => p.id === 'p1')!;
    const near = board.parts.filter((p) => p.kind === 'header' && Math.hypot(p.x - at.x, p.y - at.y) < 10);
    expect(near.length).toBeGreaterThan(0);
  });

  test('an edge pin puts its connector on the nearest edge, facing out', () => {
    const usb = board.parts.filter((p) => p.kind === 'usbc' && p.face);
    expect(usb.some((p) => p.face![0] === -1 && p.x < 0)).toBe(true);
  });

  test('a block pin asks for its block under the circle', () => {
    expect(board.pins!.p4).toBe(true);
  });
});
