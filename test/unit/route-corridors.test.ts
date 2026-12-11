import { expect, test } from 'vitest';
import { ArtKeep } from '@/art';
import { BARE, POUR, type Board, type Pad, type Part, type Plan } from '@/board';
import { GULLS } from '@/footprints';
import { MaskField, newMask, type ImageMask } from '@/image-masks';
import { addPart } from '@/place';
import { route } from '@/route';
import { boardScene } from '@/scene';
import { DEFAULT_SETTINGS, REFERENCE_SETTINGS } from '@/settings';
import { fixturePicture } from '../support/pictures';
import { cross } from '../support/segments';

type Barrier = 'none' | 'requested ground' | 'local routing off' | 'art' | 'reserved paper' | 'transparent gap' | 'bright image gap';
type StripSettings = { routing?: number; flowStrength?: number; local?: ImageMask['values']; signalPins?: boolean };

// The two chips face each other across a dark horizontal strip, with light board above and below.
function strip(barrier: Barrier = 'none', { routing = 12, flowStrength = 1, local, signalPins = true }: StripSettings = {}) {
  const W = 24, H = 12, cell = 2.54;
  const hw = W * cell / 2, hh = H * cell / 2;
  const grid = { x0: -hw, y0: -hh, cell, W, H };
  const zone = new Uint8Array(W * H), asked = new Int8Array(W * H).fill(-1);
  const tone = new Float32Array(W * H).fill(1), fill = new Float32Array(W * H), weight = new Float32Array(W * H).fill(1);
  const strength = new Float32Array(W * H);
  for (let j = 3; j < 9; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    zone[k] = POUR;
    tone[k] = 0.16;
    fill[k] = 1;
    strength[k] = flowStrength;
    if (i === 11 || i === 12) {
      if (barrier === 'requested ground') asked[k] = POUR;
      if (barrier === 'transparent gap') { weight[k] = 0; tone[k] = 1; zone[k] = BARE; }
    }
  }
  const plan: Plan = { ...grid, zone, asked, fill, weight, tone, pour: fill.slice() };
  const flow = {
    strength, dx: new Float32Array(W * H).fill(1), dy: new Float32Array(W * H),
    toneAt: barrier === 'bright image gap' ? (x: number) => Math.abs(x) < 8 ? 1 : 0.16 : undefined,
  };
  const set = { ...REFERENCE_SETTINGS, routing, zoom: 3, contours: 1, buses: 1 };
  const parts: Part[] = [], pads: Pad[] = [];
  for (const x of [-15.24, 15.24]) addPart(parts, pads, { kind: 'gull', size: [...GULLS['SOIC-14']] }, x, 0, 1, set.seed, 1);
  if (!signalPins) for (const pad of pads) {
    const facing = parts[pad.part].x < 0 ? 1 : -1;
    if (pad.out?.[0] === facing) pad.role = 'nc';
  }
  const art = barrier === 'art' ? new ArtKeep([{ fill: null, rings: [], stroke: 'dark', width: 2, lines: [[0, -hh, 0, hh]] }], hw, hh, 0.5) : undefined;
  // This paper cut lies between routing grid centres near the right bank, beyond the middle where a strip is scored.
  const paper = barrier === 'reserved paper' ? (x: number) => Math.abs(x - 10.52) < 0.1 : undefined;
  const values = barrier === 'local routing off' ? { routing: 0 } : local;
  const masks = values ? new MaskField([
    { ...newMask('rect', [], 2 * hw, 2 * hh), pts: [0.5, 0.5, barrier === 'local routing off' ? 0.06 : 0.5, 0.5], feather: 0, values },
  ], set, grid, [1, 0, 0, 1, hw, hh], { w: 2 * hw, h: 2 * hh }) : undefined;
  const { traces, vias, routingReport } = route(hw, hh, parts, pads, [], plan, set, flow, [], undefined, masks, art, true, paper);
  const { start, end, attempted, tries, withoutPins, failedPairs } = routingReport!.corridors!;
  return { traces, vias, pads, attempted, tries, withoutPins, failedPairs, pairs: routingReport!.completed.slice(start, end) };
}

test('the report distinguishes missing pins from a failed top-side connection', () => {
  const noPins = strip('none', { signalPins: false });
  expect(noPins.withoutPins).toEqual([{ parts: [0, 1], causes: ['noSignalPin', 'noSignalPin'] }]);
  expect(noPins.attempted).toBe(0);
  const noPath = strip('reserved paper');
  expect(noPath.withoutPins).toEqual([]);
  expect(noPath.failedPairs.length).toBeGreaterThan(0);
  expect(noPath.failedPairs).toHaveLength(noPath.attempted);
});

test('a pair without facing signal pins uses none of the strip tries', () => {
  const noPins = strip('none', { signalPins: false });
  expect(noPins.tries).toBe(0);
  expect(noPins.withoutPins).toHaveLength(1);
  // The same strip with signal pins facing across it spends its one try and connects.
  const board = strip();
  expect(board.tries).toBe(1);
  expect(board.withoutPins).toEqual([]);
});

test('a dark strip carries connected signals from one facing pin bank to the other', () => {
  const board = strip();
  expect(board.pairs.length).toBeGreaterThan(1);
  expect(board.attempted).toBeGreaterThanOrEqual(board.pairs.length);
  expect(board.attempted).toBeLessThanOrEqual(3);
  const nets = new Set<number>();
  // Down this straight strip, successive pin pairs have space for separate, ordered lanes.
  const lanes = [...board.pairs].sort(([a], [b]) => board.pads[a].y - board.pads[b].y);
  let lastY = -Infinity;
  for (const [a, b] of lanes) {
    const A = board.pads[a], B = board.pads[b];
    expect(A.part).not.toBe(B.part);
    expect([A.role, B.role]).toEqual(['sig', 'sig']);
    expect(A.net).toBe(B.net);
    expect(B.y).toBeGreaterThan(lastY);
    lastY = B.y;
    expect(nets.has(A.net)).toBe(false);
    nets.add(A.net);
    const copper = board.traces.filter((t) => t.corridor && t.net === A.net);
    const endsOn = (pad: Pad, pts: number[]) => (pts[0] === pad.x && pts[1] === pad.y) || (pts.at(-2) === pad.x && pts.at(-1) === pad.y);
    expect(copper.some(({ pts }) => endsOn(A, pts) && endsOn(B, pts))).toBe(true);
  }
  expect(board.traces.filter((t) => t.corridor).every((t) => nets.has(t.net))).toBe(true);
  for (const a of board.traces.filter((t) => t.corridor)) for (const b of board.traces) {
    if (a.net === b.net) continue;
    for (let i = 2; i < a.pts.length; i += 2) for (let j = 2; j < b.pts.length; j += 2)
      expect(cross(a.pts.slice(i - 2, i + 2), b.pts.slice(j - 2, j + 2))).toBe(false);
  }
  expect(strip()).toEqual(board);
});

test.each<Barrier>(['requested ground', 'local routing off', 'art', 'reserved paper', 'transparent gap'])(
  'the corridor cannot cross a strip interrupted by %s', (barrier) => {
    expect(strip(barrier).pairs).toHaveLength(0);
  },
);

test('a corridor needs routing and support from the image direction', () => {
  expect(strip('none', { routing: 0 }).pairs).toHaveLength(0);
  expect(strip('none', { flowStrength: 0 }).pairs).toHaveLength(0);
  expect(strip('none', { routing: 0, local: { routing: 12 } }).pairs).toEqual(strip().pairs);
  expect(strip('none', { flowStrength: 0.45 }).pairs.length).toBeGreaterThan(0);
  expect(strip('none', { flowStrength: 0.45, local: { contours: 0 } }).pairs).toHaveLength(0);
});

test.each<Barrier>(['reserved paper', 'bright image gap'])('a route rejected by %s leaves the same copper as skipping the attempt', (barrier) => {
  const blocked = strip(barrier);
  expect(blocked.attempted).toBeGreaterThan(0);
  expect(blocked.pairs).toHaveLength(0);
  const skipped = strip(barrier, { flowStrength: 0 });
  expect(blocked.traces).toEqual(skipped.traces);
  expect(blocked.vias).toEqual(skipped.vias);
  expect(blocked.pads).toEqual(skipped.pads);
});

test('the logo diagonal carries a continuous signal with or without ground pour and lab reporting', () => {
  const pic = fixturePicture('logo');
  const settings = { ...DEFAULT_SETTINGS, image: pic.id, imageName: pic.name, imagePreserveSpace: true, seed: 1 };
  const { board, cam } = boardScene(pic, settings, undefined, false, undefined, true);
  // The diagonal under review runs from (143.5, 147.5) to (181, 165.7) in sheet mm.
  // A single trace must cross two cuts 10 mm apart, inside its 10 mm wide band at each cut.
  const crossesDiagonal = (pts: number[], x: number) => {
    const middle = 147.5 + (x - 143.5) * (165.7 - 147.5) / (181 - 143.5);
    for (let i = 2; i < pts.length; i += 2) {
      const ax = cam.sx(pts[i - 2], pts[i - 1]), bx = cam.sx(pts[i], pts[i + 1]);
      if ((ax - x) * (bx - x) > 0 || ax === bx) continue;
      const ay = cam.sy(pts[i - 2], pts[i - 1], 0), by = cam.sy(pts[i], pts[i + 1], 0);
      if (Math.abs(ay + (by - ay) * (x - ax) / (bx - ax) - middle) <= 5) return true;
    }
    return false;
  };
  expect(board.traces.some(({ pts, net, corridor }) => {
    if (!corridor || !crossesDiagonal(pts, 153) || !crossesDiagonal(pts, 163)) return false;
    const ends = [0, pts.length - 2].map((i) => board.pads.find((p) => p.net === net && p.role === 'sig' && p.x === pts[i] && p.y === pts[i + 1]));
    return ends[0] && ends[1] && ends[0].part !== ends[1].part;
  })).toBe(true);

  const geometry = ({ parts, pads, traces, vias }: Board) => ({ parts, pads, traces, vias });
  const ordinary = boardScene(pic, settings).board;
  expect(geometry(ordinary)).toEqual(geometry(board));
  expect(geometry(boardScene(pic, { ...settings, pour: !settings.pour }).board)).toEqual(geometry(ordinary));
}, 30000);
