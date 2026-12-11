import { expect, test } from 'vitest';
import { POUR, type Pad, type Part, type Plan, type Via } from '@/board';
import { addPart } from '@/place';
import { route } from '@/route';
import { REFERENCE_SETTINGS } from '@/settings';

test('failed fan-outs leave both layers free for ground stitching', () => {
  const field = new Float32Array([1]);
  const plan: Plan = { x0: -12, y0: -12, cell: 24, W: 1, H: 1, zone: new Uint8Array([POUR]), fill: field, tone: field, weight: field, pour: field };
  const set = { ...REFERENCE_SETTINGS, zoom: 1, routing: 4, buses: 0 };
  // All the balls are inside the keep-out. Fan-outs can try vias outside it but cannot reach them.
  const keepClear = (x: number, y: number) => Math.max(Math.abs(x), Math.abs(y)) <= 6;
  const parts: Part[] = [], pads: Pad[] = [];
  addPart(parts, pads, { kind: 'bga', size: [10, 8, 1.4] }, 0, 0, 0, set.seed, 1);
  const empty = route(12, 12, [], [], [], plan, set, undefined, [], keepClear);
  const routed = route(12, 12, parts, pads, [], plan, set, undefined, [], keepClear);

  const positions = (vias: Via[]) => vias.map(({ x, y }) => [x, y]);
  expect(empty.vias.length).toBeGreaterThan(0);
  expect(routed.traces).toHaveLength(0);
  expect(positions(routed.vias)).toEqual(positions(empty.vias));
});
