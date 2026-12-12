/**
 * Rules for types of component: what survives a link, and that the layout keeps to them, for the
 * whole drawing and under a mask. The board rules with rules on are checked in layout-steered.test.ts.
 */
import { describe, expect, test } from 'vitest';
import { MaskField, newMask, validMasks } from '@/image-masks';
import { EXOTIC_PINS, newPin } from '@/image-pins';
import { LOGIC } from '@/board';
import { place } from '@/place';
import { neutralRule, PARTS, SIZE_RANGE, span, validRules, type PartRule } from '@/part-rules';
import { PART_TYPE_IDS, partType } from '@/part-types';
import { boardScene } from '@/scene';
import { REFERENCE_SETTINGS, type Settings } from '@/settings';
import { fixturePicture } from '../support/pictures';

const rule = (type: PartRule['type'], more: Partial<PartRule> = {}): PartRule => ({ ...neutralRule(type), ...more });

test.each([
  'spiderwebCoils', 'eproms', 'waferSwitches', 'reedSwitches', 'humiditySensors', 'filamentLamps', 'potCores',
  'movingMeters', 'flipDots', 'magicEyes', 'cameras', 'pirSensors', 'rangefinders', 'fans', 'speakers',
  'vibrationMotors', 'opticalEncoders', 'transformers', 'springTanks',
] as const)('%s honours its own size and orientation rules in automatic placement and as a pin', (type) => {
  const field = new Float32Array(400).fill(1);
  const plan = { x0: -50, y0: -50, W: 20, H: 20, cell: 5, zone: new Uint8Array(400).fill(LOGIC), fill: field, pour: field, weight: field, tone: field };
  const set = { ...REFERENCE_SETTINGS, bearing: 0, partsOff: [...PART_TYPE_IDS] };
  const [small, large] = PARTS[type];
  const middle = (span(small.kind, small.size) + span(large.kind, large.size)) / 2;
  const automatic = place(50, 50, plan, { ...set, exotics: [type], partRules: [rule(type, { most: middle, turn: 1 })] }, false);
  expect(automatic.parts.length).toBeGreaterThan(0);
  for (const part of automatic.parts) {
    expect(part).toMatchObject(small);
    expect(part.rot % 2).toBe(0);
  }
  const pinned = place(50, 50, plan, { ...set, partRules: [rule(type, { least: middle, turn: 0, chance: 0 })] }, false,
    undefined, undefined, [{ id: 'p1', kind: EXOTIC_PINS[type], x: 0, y: 0 }]);
  expect(pinned.parts).toHaveLength(1);
  expect(pinned.parts[0]).toMatchObject(large);
  expect(pinned.parts[0].rot % 2).toBe(1);
});

test.each([[0, 0], [90, 3], [180, 2], [270, 1]])('scales and dot matrices read left to right at bearing %i', (bearing, rot) => {
  const field = new Float32Array([1]);
  const plan = { x0: -50, y0: -50, W: 1, H: 1, cell: 100, zone: new Uint8Array([LOGIC]), fill: field, pour: field, weight: field, tone: field };
  const set = { ...REFERENCE_SETTINGS, bearing, smallParts: 0, mediumParts: 0, largeParts: 0 };
  const { parts } = place(50, 50, plan, set, false, undefined, undefined, [
    { id: 'm', kind: 'movingMeter', x: -22, y: 0 }, { id: 'd', kind: 'flipDot', x: 22, y: 0 },
  ]);
  expect(parts.map(p => p.rot)).toEqual([rot, rot]);
});

describe('links', () => {
  test('rules keep known types once, numbers in range, least no more than most', () => {
    const [lo, hi] = SIZE_RANGE.chips;
    const out = validRules([
      { type: 'chips', chance: 9, least: 20, most: 6 },
      { type: 'chips', chance: 1 },
      { type: 'gizmos', chance: 1 },
      null,
      { type: 'valves', chance: -1, least: -5, most: 999, turn: 3 },
    ]);
    expect(out).toEqual([
      { type: 'chips', chance: 4, least: 6, most: 20 },
      { type: 'valves', chance: 0, least: SIZE_RANGE.valves[0], most: SIZE_RANGE.valves[1], turn: 1 },
    ]);
    expect(lo).toBeLessThan(4);
    expect(hi).toBeGreaterThan(40);
  });

  test('masks keep their rules', () => {
    const m = { ...newMask('ellipse', [], 100, 100), rules: [rule('chips', { chance: 2 }), { type: 'nope' }] };
    expect(validMasks([m])[0].rules).toEqual([rule('chips', { chance: 2 })]);
    expect(validMasks([{ ...m, rules: [] }])[0].rules).toBeUndefined();
  });

  test('a mask mixes its rule over the drawing’s across its feather', () => {
    const m = { ...newMask('rect', [], 100, 100), pts: [0.25, 0.5, 0.25, 0.5], feather: 0, rules: [rule('chips', { chance: 3, most: 10 })] };
    const field = new MaskField([m], REFERENCE_SETTINGS, { x0: 0, y0: 0, cell: 1, W: 100, H: 100 }, [1, 0, 0, 1, 0, 0], { w: 100, h: 100 });
    const base = neutralRule('chips');
    expect(field.rule('chips', base, 20, 50)).toMatchObject({ chance: 3, most: 10 });
    expect(field.rule('chips', base, 80, 50)).toEqual(base);
    expect(field.rule('resistors', neutralRule('resistors'), 20, 50)).toEqual(neutralRule('resistors'));
  });
});

describe.each([false, true])('the layout keeps to them (circuits %s)', (circuits) => {
  const pic = fixturePicture('typographic-art');
  const set: Settings = { ...REFERENCE_SETTINGS, bearing: 0, tilt: 70 };
  const board = (more: Partial<Settings>) => boardScene(pic, { ...set, ...more }, undefined, circuits).board;
  const ofType = <P extends { kind: string; size: number[] }>(parts: P[], t: string) => parts.filter((p) => partType(p.kind, p.size) === t);
  const plain = board({});

  test('a rule that changes nothing changes nothing', () => {
    const same = board({ partRules: [rule('chips'), rule('valves')] });
    expect(same.parts).toEqual(plain.parts);
  });

  test('chips keep within their sizes', () => {
    const sizes = (parts: { kind: string; size: number[] }[]) => ofType(parts, 'chips').map((p) => span(p.kind, p.size));
    const most = Math.floor(Math.max(...sizes(plain.parts))) - 1;
    const small = sizes(board({ partRules: [rule('chips', { most })] }).parts);
    expect(small.length).toBeGreaterThan(0);
    expect(Math.max(...small)).toBeLessThanOrEqual(most + 1e-6);
    const large = sizes(board({ partRules: [rule('chips', { least: 10 })] }).parts);
    // The circuit art's crowded board may have no room left for a chip that large.
    if (!circuits) expect(large.length).toBeGreaterThan(0);
    if (large.length) expect(Math.min(...large)).toBeGreaterThanOrEqual(10 - 1e-6);
  }, 30000);

  test('likelihood thins a type out, rules it out at zero, and makes another commoner', () => {
    const count = (parts: { kind: string; size: number[] }[], t: string) => ofType(parts, t).length;
    const half = board({ partRules: [rule('resistors', { chance: 0.3 })] });
    expect(count(half.parts, 'resistors')).toBeLessThan(count(plain.parts, 'resistors') * 0.7);
    expect(count(half.parts, 'resistors')).toBeGreaterThan(0);
    expect(count(board({ partRules: [rule('resistors', { chance: 0 })] }).parts, 'resistors')).toBe(0);
    const more = board({ partRules: [rule('chips', { chance: 4 })] });
    expect(count(more.parts, 'chips')).toBeGreaterThan(count(plain.parts, 'chips') * 1.5);
  }, 30000);

  test('orientation lays a type’s parts across the sheet, up it, or a mix', () => {
    // Bearing 0: a part lies across the sheet when its length runs along x, at quarter turns 0 and 2.
    const lying = (parts: { kind: string; size: number[]; rot: number }[]) => ofType(parts, 'chips').map((p) => p.rot % 2 === 0);
    const across = lying(board({ partRules: [rule('chips', { turn: 1 })] }).parts);
    expect(across.length).toBeGreaterThan(5);
    expect(across.every(Boolean)).toBe(true);
    const up = lying(board({ partRules: [rule('chips', { turn: 0 })] }).parts);
    expect(up.length).toBeGreaterThan(5);
    expect(up.some(Boolean)).toBe(false);
    if (!circuits) {
      const mixed = lying(board({ partRules: [rule('chips', { turn: 0.5 })] }).parts);
      expect(mixed.some(Boolean) && !mixed.every(Boolean)).toBe(true);
    }
  }, 30000);

  test('a mask’s rule applies under it', () => {
    const all = { ...newMask('rect', [], 100, 100), pts: [0.5, 0.5, 0.7, 0.7], feather: 0, rules: [rule('capacitors', { chance: 0 })] };
    expect(ofType(plain.parts, 'capacitors').length).toBeGreaterThan(0);
    const masked = board({ imageMasks: [all] });
    expect(ofType(masked.parts, 'capacitors')).toHaveLength(0);
    expect(masked.parts.length).toBeGreaterThan(0);
  }, 30000);
});

test('pins follow a rule’s sizes and orientation, and are put down whatever its likelihood', () => {
  const pic = fixturePicture('typographic-art');
  const rods = (more: Partial<Settings>, seed: number) =>
    boardScene(pic, { ...REFERENCE_SETTINGS, bearing: 0, tilt: 70, seed, imagePins: [newPin('ferriteRod', [], 0.5, 0.5)], ...more }).board.parts.filter((p) => p.kind === 'ferrite-rod');
  const seen = new Set<number>();
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    for (const p of rods({}, seed)) seen.add(p.size[0]);
    const small = rods({ partRules: [rule('ferriteRods', { chance: 0, most: 45, turn: 0 })] }, seed);
    expect(small).toHaveLength(1);
    expect(small[0].size[0]).toBe(40);
    expect(small[0].rot % 2).toBe(1);
    const large = rods({ partRules: [rule('ferriteRods', { least: 50, turn: 1 })] }, seed);
    expect(large).toHaveLength(1);
    expect(large[0].size[0]).toBe(56);
    expect(large[0].rot % 2).toBe(0);
  }
  expect(seen).toEqual(new Set([40, 56]));
}, 60000);
