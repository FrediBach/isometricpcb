import { expect, test } from 'vitest';
import { BARE, type Pad, type Part, type Plan } from '@/board';
import { GULLS } from '@/footprints';
import { MaskField, newMask } from '@/image-masks';
import { addPart } from '@/place';
import { route } from '@/route';
import { REFERENCE_SETTINGS } from '@/settings';

function longLinks(routing: number, maskRouting?: number, leftOnly = false) {
  const hw = 45, hh = 15;
  const field = new Float32Array([1]);
  const plan: Plan = { x0: -hw, y0: -hh, cell: 90, W: 1, H: 1, zone: new Uint8Array([BARE]), fill: field, weight: field, tone: field, pour: field };
  const set = { ...REFERENCE_SETTINGS, routing, zoom: 3, buses: 0 };
  const parts: Part[] = [], pads: Pad[] = [];
  for (const x of [-25.4, 25.4]) addPart(parts, pads, { kind: 'gull', size: [...GULLS['SOIC-14']] }, x, 0, 1, set.seed, 1);
  // The left chip's nearest facing pins open into a short pocket. Further along the same row the board is clear.
  const keepClear = (x: number, y: number) => x > -25.4 && x < -19 && Math.abs(y) < 1.3;
  const grid = { x0: -hw, y0: -hh, cell: 1, W: 90, H: 30 };
  const masks = maskRouting === undefined ? undefined : new MaskField([
    { ...newMask('rect', [], 90, 30), pts: leftOnly ? [0.25, 0.5, 0.25, 0.5] : [0.5, 0.5, 0.5, 0.5], feather: 0, values: { routing: maskRouting } },
  ], set, grid, [1, 0, 0, 1, hw, hh], { w: 90, h: 30 });
  const { routingReport } = route(hw, hh, parts, pads, [], plan, set, undefined, [], keepClear, masks, undefined, true);
  const { start, end } = routingReport!.longLinks!;
  return routingReport!.completed.slice(start, end);
}

test('long links use another facing pin when the nearest one cannot get out', () => {
  expect(longLinks(12).length).toBeGreaterThan(0);
});

test('long links need routing above 400% at both parts', () => {
  expect(longLinks(1, 12)).toEqual(longLinks(12));
  expect(longLinks(12, 4, true)).toHaveLength(0);
  expect(longLinks(1, 12, true)).toHaveLength(0);
});
