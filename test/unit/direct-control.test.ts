/**
 * Direct control: pins that remove, turn or swap the part under them, masks that re-roll the
 * parts in their area with a seed of their own, and board types. Each keeps the board rules (in
 * test/support/board-rules.ts), and does what it says. See docs/board-rules.md.
 */
import { describe, expect, test } from 'vitest';
import { boardAspect, boardSize, type Board, type Part } from '@/board';
import { BOARD_TYPE_KEYS, BOARD_TYPES, boardTypeOf, boardTypeValues } from '@/board-types';
import { Camera } from '@/camera';
import { apply, pictureMap } from '@/image-map';
import { MaskField, masksKey, newMask, validMasks, type ImageMask } from '@/image-masks';
import { newPin, pinsKey, validPins, type ImagePin, type PinKindId } from '@/image-pins';
import { drawingDials } from '@/app/randomize';
import { validRules } from '@/part-rules';
import { validExoticTypes } from '@/part-types';
import { validDecks } from '@/stack';
import { boardScene } from '@/scene';
import { DEFAULT_SETTINGS, REFERENCE_SETTINGS, type Settings } from '@/settings';
import { PICTURES } from '../support/pictures';
import { boardRules, set, type LayoutCase } from '../support/board-rules';

/** Layouts are slow: each test lays out a board or two. */
const SLOW = 120_000;

const pin = (kind: PinKindId, x: number, y: number, more: Partial<ImagePin> = {}, id = 'p1'): ImagePin => ({ ...newPin(kind, [], x, y), id, ...more });
const area = (more: Partial<ImageMask>): ImageMask => ({ ...newMask('rect', [], 100, 100), pts: [0.3, 0.5, 0.2, 0.3], feather: 0, ...more });

boardRules([
  ['landscape, parts removed, turned and swapped', PICTURES.landscape, {
    imagePins: [
      pin('removePart', 0.3, 0.4, {}, 'a'), pin('removePart', 0.62, 0.55, {}, 'b'),
      pin('turnPart', 0.45, 0.35, { turn: 1 }, 'c'), pin('turnPart', 0.7, 0.3, { turn: 2 }, 'd'), pin('turnPart', 0.2, 0.7, { turn: 3 }, 'e'),
      pin('swapPart', 0.5, 0.6, { swap: 'processor' }, 'f'), pin('swapPart', 0.8, 0.7, { swap: 'led' }, 'g'),
    ],
  }],
  ['landscape, two areas re-rolled', PICTURES.landscape, { imageMasks: [area({ seed: 17 }), area({ id: 'm2', pts: [0.7, 0.4, 0.15, 0.25], seed: 4242 })] }],
  ...BOARD_TYPES.filter((t) => t.id !== 'general').map((t): LayoutCase => [`landscape, ${t.label} board`, PICTURES.landscape, boardTypeValues(t)]),
]);

/** A board laid out from the landscape with the reference settings and `more`, and where its parts lie on the picture. */
function laid(more: Partial<Settings> = {}) {
  const pic = PICTURES.landscape();
  const s = set(pic, more);
  const { board } = boardScene(pic, s);
  const cam = new Camera(s);
  const map = pictureMap(cam, s, pic, boardSize(cam, s, boardAspect(pic)));
  /** Where a point of the board lies on the picture, as fractions of its width and height. */
  const onPicture = (x: number, y: number): [number, number] => {
    const [px, py] = apply(map.fromBoard, x, y);
    return [px / map.w, py / map.h];
  };
  return { board, onPicture };
}

/** The part of the same kind and size standing where `p` stood, if any. */
const at = (b: Board, p: Part) => b.parts.find((q) => q.kind === p.kind && q.size.join() === p.size.join() && Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6);
const key = (p: Part) => `${p.kind}:${p.size.join(',')}:${p.x.toFixed(3)}:${p.y.toFixed(3)}:${p.rot}`;

describe('pins that change the part under them', () => {
  test('links keep a turn of one to three quarters and a swap to a part pin', () => {
    const pins = validPins([
      { ...newPin('turnPart', []), turn: 7 },
      { ...newPin('turnPart', []), id: 'p2', turn: 'left' },
      { ...newPin('swapPart', []), id: 'p3', swap: 'usbc' },
      { ...newPin('swapPart', []), id: 'p4', swap: 'processor' },
    ]);
    expect(pins.map((p) => p.turn ?? p.swap)).toEqual([3, 1, 'logicChip', 'processor']);
    expect(pinsKey([pin('turnPart', 0.5, 0.5, { turn: 1 })])).not.toBe(pinsKey([pin('turnPart', 0.5, 0.5, { turn: 2 })]));
    expect(pinsKey([pin('swapPart', 0.5, 0.5, { swap: 'led' })])).not.toBe(pinsKey([pin('swapPart', 0.5, 0.5, { swap: 'crystal' })]));
  });

  // The board as laid out, and a chip on it to change: a gull away from the edges.
  const plain = laid();
  const chip = plain.board.parts.find((p) => p.kind === 'gull' && Math.abs(p.x) < 30 && Math.abs(p.y) < 20)!;
  const [cx, cy] = plain.onPicture(chip.x, chip.y);

  test('a remove pin takes the part away and leaves every other where it was', () => {
    const { board } = laid({ imagePins: [pin('removePart', cx, cy)] });
    expect(board.pins!.p1).toBe(true);
    expect(at(board, chip)).toBeUndefined();
    expect(board.parts.length).toBe(plain.board.parts.length - 1);
    const before = new Set(plain.board.parts.filter((p) => p !== chip).map(key));
    expect(board.parts.every((p) => before.has(key(p)))).toBe(true);
  }, SLOW);

  test('a turn pin turns the part about its middle, its pads with it', () => {
    const { board } = laid({ imagePins: [pin('turnPart', cx, cy, { turn: 2 })] });
    expect(board.pins!.p1).toBe(true);
    const turned = at(board, chip)!;
    expect(turned.rot).toBe((chip.rot + 2) % 4);
    // Half a turn puts each pad where it was mirrored through the middle.
    const was = chip.pads.map((k) => plain.board.pads[k]);
    const now = turned.pads.map((k) => board.pads[k]);
    now.forEach((q, i) => {
      expect(q.x).toBeCloseTo(2 * chip.x - was[i].x, 6);
      expect(q.y).toBeCloseTo(2 * chip.y - was[i].y, 6);
    });
  }, SLOW);

  test('a swap pin puts the chosen part in the old one’s place', () => {
    const { board } = laid({ imagePins: [pin('swapPart', cx, cy, { swap: 'crystal' })] });
    expect(board.pins!.p1).toBe(true);
    expect(at(board, chip)).toBeUndefined();
    expect(board.parts.some((p) => p.kind === 'crystal' && Math.hypot(p.x - chip.x, p.y - chip.y) < 8)).toBe(true);
  }, SLOW);

  test('a change pin on bare ground has nothing to change, and a connector on the edge keeps its turn', () => {
    const usb = pin('usbc', 0, 0.5, {}, 'usb');
    const pinned = laid({ imagePins: [usb] });
    const plug = pinned.board.parts.find((p) => p.kind === 'usbc' && p.face)!;
    const [px, py] = pinned.onPicture(plug.x, plug.y);
    const { board } = laid({ imagePins: [usb, pin('turnPart', px, py), pin('removePart', -0.4, -0.4, {}, 'p2')] });
    expect(board.pins).toMatchObject({ usb: true, p1: false, p2: false });
    expect(at(board, plug)!.rot).toBe(plug.rot);
  }, SLOW);
});

describe('a mask with a seed of its own', () => {
  test('links keep a whole seed in range, and it steers the layout’s cache key', () => {
    const [m] = validMasks([area({ seed: 12.4 })]);
    expect(m.seed).toBe(12);
    expect(validMasks([area({ seed: 0 })])[0].seed).toBeUndefined();
    expect(masksKey([area({ seed: 3 })], [], true)).not.toBe(masksKey([area({ seed: 4 })], [], true));
  });

  test('the seed holds where the mask applies at least half', () => {
    const grid = { x0: 0, y0: 0, cell: 1, W: 100, H: 100 };
    const field = new MaskField([area({ seed: 9 })], REFERENCE_SETTINGS, grid, [1, 0, 0, 1, 0, 0], { w: 100, h: 100 });
    expect(field.seeded).toBe(true);
    expect(field.seedAt(30, 50)).toBe(9);
    expect(field.seedAt(80, 50)).toBeUndefined();
    const faint = new MaskField([area({ seed: 9, amount: 0.4 })], REFERENCE_SETTINGS, grid, [1, 0, 0, 1, 0, 0], { w: 100, h: 100 });
    expect(faint.seedAt(30, 50)).toBeUndefined();
  });

  test('re-rolls the parts inside and leaves those well outside where they were', () => {
    const plain = laid();
    // The left third of the picture.
    const mask = area({ pts: [0.17, 0.5, 0.17, 0.5], seed: 31 });
    const rolled = laid({ imageMasks: [mask] });
    const inside = (b: ReturnType<typeof laid>, p: Part) => b.onPicture(p.x, p.y)[0] < 0.3;
    const outside = (b: ReturnType<typeof laid>, p: Part) => b.onPicture(p.x, p.y)[0] > 0.45;
    const same = (a: Part[], b: Part[]) => {
      const keys = new Set(b.map(key));
      return a.filter((p) => keys.has(key(p))).length / Math.max(1, a.length);
    };
    const inPlain = plain.board.parts.filter((p) => inside(plain, p)), inRolled = rolled.board.parts.filter((p) => inside(rolled, p));
    const outPlain = plain.board.parts.filter((p) => outside(plain, p)), outRolled = rolled.board.parts.filter((p) => outside(rolled, p));
    expect(same(inPlain, inRolled)).toBeLessThan(0.6);
    expect(same(outPlain, outRolled)).toBeGreaterThan(0.85);
    // The same seed lays the area out the same way again; another lays it out anew.
    expect(laid({ imageMasks: [mask] }).board.parts.map(key)).toEqual(rolled.board.parts.map(key));
    const again = laid({ imageMasks: [{ ...mask, seed: 32 }] });
    expect(same(inRolled, again.board.parts.filter((p) => inside(again, p)))).toBeLessThan(0.6);
  }, SLOW);
});

/** The stacking dials' ranges, which Randomize leaves alone. */
const STACK_DIALS: Partial<Record<string, { min: number; max: number }>> = { stackMost: { min: 1, max: 4 }, stackSize: { min: 0.2, max: 1 }, stackGap: { min: 0, max: 25 } };

describe('board types', () => {
  test('each sets every one of its keys to a value its control can take', () => {
    for (const t of BOARD_TYPES) {
      expect(Object.keys(t.values).sort()).toEqual([...BOARD_TYPE_KEYS].sort());
      for (const k of BOARD_TYPE_KEYS) {
        const v = t.values[k];
        if (typeof v === 'number') {
          const dial = drawingDials[k as keyof typeof drawingDials] ?? STACK_DIALS[k] ?? { min: -1, max: 1 };
          expect(v, `${t.id} ${k}`).toBeGreaterThanOrEqual(dial.min);
          expect(v, `${t.id} ${k}`).toBeLessThanOrEqual(dial.max);
        }
      }
      // What a link or storage keeps of them is what they set.
      expect(validRules(t.values.partRules)).toEqual(t.values.partRules);
      expect(validExoticTypes(t.values.exotics)).toEqual(t.values.exotics);
      expect(validDecks(t.values.decks)).toEqual(t.values.decks);
    }
  });

  test('the drawing’s type is the one whose settings it has, and none once one is moved', () => {
    expect(boardTypeOf(DEFAULT_SETTINGS)?.id).toBe('general');
    for (const t of BOARD_TYPES) expect(boardTypeOf({ ...DEFAULT_SETTINGS, ...boardTypeValues(t) })?.id).toBe(t.id);
    const retro = BOARD_TYPES.find((t) => t.id === 'retro')!;
    expect(boardTypeOf({ ...DEFAULT_SETTINGS, ...boardTypeValues(retro), repetition: 0.71 })).toBeUndefined();
  });

  test('the types differ from one another', () => {
    const seen = new Set(BOARD_TYPES.map((t) => JSON.stringify(t.values)));
    expect(seen.size).toBe(BOARD_TYPES.length);
  });
});
