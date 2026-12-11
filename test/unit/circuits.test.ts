import { expect, test } from 'vitest';
import { bus, bufferedBus, drivers, crossing, localRecipes, rcChannels, topPaths } from '@/recipes';
import { sampleBoard } from '../../lab/samples';
import { render } from '@/render';
import { polylineLength } from '@/plot';
import { planDrawing } from '@/panels';
import { boardScene } from '@/scene';
import { REFERENCE_SETTINGS } from '@/settings';
import { fixturePicture } from '../support/pictures';
import { partCounts } from '@/part-mix';
import { EXOTIC_TYPE_IDS, PART_TYPE_IDS, partType } from '@/part-types';
import { strokePaths } from '@/strokes';

const samples = [bus(4, 24, 8), crossing(12), drivers(16, 5), bufferedBus(4, 24, 8), rcChannels(3, 6, 6), rcChannels(3, 6, -6), ...localRecipes()];

test.each(samples)('$name reaches its intended pads and keeps other nets clear', (recipe) => {
  const { board } = sampleBoard(recipe, 2);
  for (const c of board.assemblies![0].connections) {
    const a = board.pads[c.from],
      b = board.pads[c.to];
    expect(a.net).toBe(b.net);
    expect(c.pts.slice(0, 2)).toEqual([a.x, a.y]);
    expect(c.pts.slice(-2)).toEqual([b.x, b.y]);
    for (const [pad, step] of [
      [a, 2],
      [b, -2],
    ] as const) {
      if (!pad.out) continue;
      let i = step > 0 ? 0 : c.pts.length - 2;
      while (i >= 0 && i < c.pts.length && Math.hypot(c.pts[i] - pad.x, c.pts[i + 1] - pad.y) < 1e-6) i += step;
      expect((c.pts[i] - pad.x) * pad.out[0] + (c.pts[i + 1] - pad.y) * pad.out[1]).toBeGreaterThan(0);
    }
    for (const pts of topPaths(c)) {
      expect(board.traces.some((t) => t.net === a.net && t.pts.length === pts.length && t.pts.every((v, i) => v === pts[i]))).toBe(true);
      for (let i = 2; i < pts.length; i += 2) {
        const x = pts[i - 2],
          y = pts[i - 1],
          dx = pts[i] - x,
          dy = pts[i + 1] - y;
        expect(Math.min(Math.abs(dx), Math.abs(dy), Math.abs(Math.abs(dx) - Math.abs(dy)))).toBeLessThan(1e-6);
        const n = Math.ceil(Math.hypot(dx, dy) / 0.1);
        for (let j = 0; j < n; j++) {
          const px = x + (dx * j) / n,
            py = y + (dy * j) / n;
          for (const pad of board.pads.filter((p) => p.net !== a.net))
            if (Math.abs(px - pad.x) < pad.hx && Math.abs(py - pad.y) < pad.hy) throw Error(recipe.name + ' crosses a foreign pad');
          for (const t of board.traces.filter((t) => t.net !== a.net))
            for (let k = 2; k < t.pts.length; k += 2) {
              const ax = t.pts[k - 2],
                ay = t.pts[k - 1],
                vx = t.pts[k] - ax,
                vy = t.pts[k + 1] - ay;
              const along = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
              if (Math.hypot(px - ax - vx * along, py - ay - vy * along) < (t.width + c.width) / 2 - 0.02)
                throw Error(recipe.name + ' crosses foreign copper');
            }
        }
      }
    }
    if (c.bridge)
      for (const [x, y] of [c.bridge.slice(0, 2), c.bridge.slice(2)])
        expect(board.vias.some((v) => v.x === x && v.y === y && v.net === a.net)).toBe(true);
  }
});

test('a four-lane bend keeps pin order and distinct nets; the filter branches on its output', () => {
  const { board } = sampleBoard(samples[0], 4.55);
  const nets = board.parts[0].pads.map((k) => board.pads[k].net);
  expect(new Set(nets).size).toBe(4);
  expect(board.parts[1].pads.map((k) => board.pads[k].net)).toEqual(nets);
  const power = sampleBoard(
    localRecipes().find((r) => r.name === 'power filter')!,
    1
  ).board;
  const output = power.pads[power.parts[1].pads[1]].net;
  expect(power.pads[power.parts[2].pads[0]].net).toBe(output);
  expect(power.pads[power.parts[3].pads[0]].net).toBe(output);
});

test('the centreline preserves a paper opening', () => {
  const ink = (x: number, y: number) => Math.abs(x) < 15 && Math.abs(y) < 11 && (Math.abs(x) > 7 || Math.abs(y) > 5);
  const paths = strokePaths(18, 14, 1, ink);
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) for (let k = 0; k < path.length; k += 2) expect(ink(path[k], path[k + 1])).toBe(true);
});

test('pour and pen changes preserve the actual assemblies', () => {
  const pic = fixturePicture('typographic-art'),
    set = { ...REFERENCE_SETTINGS, zoom: 4.55, bearing: 0, tilt: 70 };
  const scene = boardScene(pic, set, undefined, true);
  const svg = () => planDrawing(render(scene).pens, set, scene.cam.layout).svg;
  const before = svg();
  const a = scene.board;
  expect(a.assemblies!.length).toBeGreaterThan(3);
  const b = boardScene(pic, { ...set, pour: false, pens: ['#111111', '#222222', '#333333', '#444444', '#555555'] }, undefined, true).board;
  expect(a).toBe(b);
  boardScene(pic, { ...set, seed: 17, pour: false }, undefined, true);
  const rebuilt = boardScene(pic, set, undefined, true);
  expect(planDrawing(render(rebuilt).pens, set, rebuilt.cam.layout).svg).toEqual(before);
  expect(a.parts).toEqual(b.parts);
  expect(a.traces).toEqual(b.traces);
  expect(a.assemblies).toEqual(b.assemblies);
}, 30000);

test.each([false, true])('size exclusions apply across the complete board (circuits %s)', (circuits) => {
  const pic = fixturePicture('typographic-art');
  const set = { ...REFERENCE_SETTINGS, bearing: 0, tilt: 70, smallParts: 0, largeParts: 0 };
  const board = boardScene(pic, set, undefined, circuits).board;
  const [small, medium, large] = partCounts(board.parts);
  expect([small, large]).toEqual([0, 0]);
  expect(medium).toBeGreaterThan(0);
  const empty = boardScene(pic, { ...set, mediumParts: 0 }, undefined, circuits).board;
  expect(empty.parts).toHaveLength(0);
  expect(empty.pads).toHaveLength(0);
  expect(empty.holes.length).toBeGreaterThan(0);
});

test.each([false, true])('switched-off types of component stay off the complete board (circuits %s)', (circuits) => {
  const pic = fixturePicture('typographic-art');
  const set = { ...REFERENCE_SETTINGS, bearing: 0, tilt: 70 };
  const types = (parts: { kind: string; size: number[] }[]) => new Set(parts.map((p) => partType(p.kind, p.size)));
  const all = types(boardScene(pic, set, undefined, circuits).board.parts);
  expect(all.has('resistors') && all.has('capacitors')).toBe(true);
  const board = boardScene(pic, { ...set, partsOff: ['resistors', 'capacitors'] }, undefined, circuits).board;
  const left = types(board.parts);
  expect(left.has('resistors') || left.has('capacitors')).toBe(false);
  expect(board.parts.length).toBeGreaterThan(0);
  const empty = boardScene(pic, { ...set, partsOff: [...PART_TYPE_IDS] }, undefined, circuits).board;
  expect(empty.parts).toHaveLength(0);
  expect(empty.holes.length).toBeGreaterThan(0);
}, 20000);

test('extra routing increases visible trace length on the astronaut', () => {
  const pic = fixturePicture('astronaut');
  const visibleLength = (routing: number) => {
    const scene = boardScene(pic, { ...REFERENCE_SETTINGS, routing }, undefined, true);
    const tally = new Map<string, number[][]>();
    render(scene, undefined, tally);
    return (tally.get('traces') ?? []).reduce((mm, line) => mm + polylineLength(line), 0);
  };
  expect(visibleLength(4)).toBeGreaterThan(visibleLength(1) * 1.1);
}, 20000);

test.each([false, true])('long routing crosses distant board regions (circuits %s)', (circuits) => {
  const pic = fixturePicture('astronaut');
  const spans = (routing: number) => boardScene(pic, { ...REFERENCE_SETTINGS, routing }, undefined, circuits).board.traces.map(({ pts }) =>
    Math.hypot(pts[pts.length - 2] - pts[0], pts[pts.length - 1] - pts[1]));
  const before = spans(4), after = spans(12);
  expect(Math.max(...after)).toBeGreaterThan(Math.max(...before) * 1.2);
  expect(after.filter(mm => mm > 40).length).toBeGreaterThan(before.filter(mm => mm > 40).length);
}, 20000);

test('classic through-hole lettering keeps pad connections visible at print size', () => {
  const pic = fixturePicture('typographic-art');
  const set = {
    ...REFERENCE_SETTINGS, seed: 66685, era: 1, zoom: 1, bearing: 0, tilt: 70, boardEdge: false,
    imageLight: -0.2, imageHatching: 0.06, imagePreserveSpace: true, likeness: 1,
    heightScale: 1.05, density: 1, smallParts: 2, mediumParts: 1.6, largeParts: 0.25,
    routing: 12, contours: 1, blockSize: 0.95, pour: false, detail: 0.85, humanize: 0.2,
    boardName: 'ART CIRCUIT',
  };
  const scene = boardScene(pic, set);
  const tally = new Map<string, number[][]>();
  render(scene, undefined, tally);
  const mm = (tally.get('traces') ?? []).reduce((sum, line) => sum + polylineLength(line), 0);
  expect(mm).toBeGreaterThan(4800);
  const { parts, pads, routingReport } = scene.board;
  const connected = new Set<number>();
  for (const [from, to] of routingReport!.completed) {
    const a = pads[from], b = pads[to];
    if (a.part === b.part || a.role !== b.role || a.net !== b.net) continue;
    for (const p of [a, b])
      if (['axial', 'radial', 'disc'].includes(parts[p.part].kind)) connected.add(p.part);
  }
  expect(connected.size).toBeGreaterThan(100);
}, 20000);

test.each([false, true])('exotic types stay off until switched on, then each puts its own parts down (circuits %s)', (circuits) => {
  const pic = fixturePicture('typographic-art');
  const set = { ...REFERENCE_SETTINGS, bearing: 0, tilt: 70 };
  const exotic = (parts: { kind: string; size: number[] }[]) => new Set(parts.map((p) => partType(p.kind, p.size)).filter((t) => (EXOTIC_TYPE_IDS as string[]).includes(t ?? '')));
  expect(exotic(boardScene(pic, set, undefined, circuits).board.parts).size).toBe(0);
  const all = exotic(boardScene(pic, { ...set, exotics: [...EXOTIC_TYPE_IDS] }, undefined, circuits).board.parts);
  expect(all.size).toBeGreaterThanOrEqual(5);
  const one = exotic(boardScene(pic, { ...set, exotics: ['airCoils'] }, undefined, circuits).board.parts);
  expect([...one]).toEqual(['airCoils']);
}, 30000);
