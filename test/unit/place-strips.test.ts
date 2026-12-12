import { expect, test } from 'vitest';
import { apply, pictureMap } from '@/image-map';
import { newMask, type ImageMask } from '@/image-masks';
import { toneAt } from '@/image-read';
import { boardScene } from '@/scene';
import { DEFAULT_SETTINGS, type Settings } from '@/settings';
import { fixturePicture } from '../support/pictures';
import { cross } from '../support/segments';

const pic = fixturePicture('typographic-art');
const settings: Settings = {
  ...DEFAULT_SETTINGS, image: pic.id, imageName: pic.name, seed: 1,
  sheet: 'a3', landscape: true, bearing: 0, tilt: 70, zoom: 4.55, penWidth: 0.35, imageFit: 'fit', boardName: 'PCB',
};
const draw = (more: Partial<Settings> = {}) => boardScene(pic, { ...settings, ...more });
const wholePicture = (values: ImageMask['values']): ImageMask => ({
  ...newMask('rect', [], pic.w, pic.h), pts: [0.5, 0.5, 0.5, 0.5], feather: 0, values,
});

test('a sparse letter stroke carries a complete pad-to-pad circuit', () => {
  const { board, cam, target } = draw();
  const groups = board.assemblies!;
  // At this projection the A ends at x=157 mm and the R starts at x=169 mm.
  const onA = (x: number, y: number) => cam.sx(x, y) < 163 && (toneAt(target, cam.sx(x, y), cam.sy(x, y, 0)) ?? 1) < 0.5;
  expect(groups.some(g => g.connections.some(c => {
    const a = board.pads[c.from], b = board.pads[c.to];
    return onA(a.x, a.y) && onA(b.x, b.y) && Math.hypot(b.x - a.x, b.y - a.y) > 1.27;
  }))).toBe(true);
  for (const g of groups) {
    const existingPads = board.pads.filter(p => p.part < Math.min(...g.parts));
    for (const i of g.parts) {
      const p = board.parts[i];
      expect(p.x / 1.27).toBeCloseTo(Math.round(p.x / 1.27));
      expect(p.y / 1.27).toBeCloseTo(Math.round(p.y / 1.27));
      expect(p.pads.every(k => board.pads[k].part === i)).toBe(true);
      expect(board.parts.some(q => q !== p && Math.abs(p.x - q.x) < p.cx + q.cx && Math.abs(p.y - q.y) < p.cy + q.cy)).toBe(false);
      const nearestPad = Math.min(...existingPads.map(q => Math.hypot(q.x - p.x, q.y - p.y)));
      expect(nearestPad).toBeGreaterThanOrEqual(2 * 1.27 - 1e-8);
    }
    for (const c of g.connections) {
      const a = board.pads[c.from], b = board.pads[c.to];
      expect(g.parts).toContain(a.part);
      expect(g.parts).toContain(b.part);
      expect(a.part).not.toBe(b.part);
      expect(a.net).toBeGreaterThan(0);
      expect(a.net).toBe(b.net);
      expect([a.role, b.role]).toEqual(['sig', 'sig']);
      const ground = board.pads[board.parts[b.part].pads.find(k => k !== c.to)!];
      expect(ground.role).toBe('gnd');
      expect(ground.net).not.toBe(a.net);
      expect(c.bridge).toBeUndefined();
      // The router must emit the reserved copper as well as joining the net numbers.
      const t = board.traces.find(t => t.net === a.net && t.pts.length === c.pts.length && t.pts.every((v, i) => v === c.pts[i]));
      expect(t).toBeDefined();
      for (const [index, pad] of [[0, a], [c.pts.length - 2, b]] as const) {
        expect(c.pts[index]).toBeCloseTo(pad.x);
        expect(c.pts[index + 1]).toBeCloseTo(pad.y);
      }
      const crosses = board.traces.some(other => {
        if (other.net === a.net) return false;
        for (let i = 2; i < c.pts.length; i += 2) for (let j = 2; j < other.pts.length; j += 2) {
          if (cross(c.pts.slice(i - 2, i + 2), other.pts.slice(j - 2, j + 2))) return true;
        }
        return false;
      });
      expect(crosses).toBe(false);
    }
  }
  // The pour decides where tuning adds parts afterwards, but not the circuits on the strokes or their copper.
  const circuits = (b: typeof board) => b.assemblies!.map(g => ({
    kind: g.kind,
    parts: g.parts.map(i => [b.parts[i].kind, b.parts[i].x, b.parts[i].y, b.parts[i].rot]),
    copper: g.connections.map(c => c.pts),
  }));
  const withPour = draw({ pour: !settings.pour }).board;
  expect(circuits(withPour)).toEqual(circuits(board));
  for (const g of withPour.assemblies!) for (const c of g.connections) {
    expect(withPour.traces.some(t => t.pts.length === c.pts.length && t.pts.every((v, i) => v === c.pts[i]))).toBe(true);
  }
}, 30000);

test('a reserved ground block and locally disabled routing leave the stroke without added circuits', () => {
  expect(draw({ imageMasks: [{ ...wholePicture({}), zone: 'pour' }] }).board.assemblies).toEqual([]);
  expect(draw({ imageMasks: [wholePicture({ routing: 0 })] }).board.assemblies).toEqual([]);
  const enabled = draw({ routing: 0, imageMasks: [wholePicture({ routing: settings.routing })] }).board;
  expect(enabled.assemblies!.length).toBeGreaterThan(0);
  for (const g of enabled.assemblies!) for (const c of g.connections) {
    expect(enabled.pads[c.from].net).toBeGreaterThan(0);
    expect(enabled.pads[c.from].net).toBe(enabled.pads[c.to].net);
  }
});

test('spare terminals on the lettering connect only to nearby pads of the same role', () => {
  // At seed 2 a distant bus once reached a spare input across the opening of the R; since the
  // layout changed, seed 5 is the one whose spare terminals are wired.
  const { board } = boardScene(pic, { ...settings, seed: 5 }, undefined, false, undefined, true);
  const ports = new Set(board.assemblies!.flatMap(g => g.ports));
  const pairs = board.routingReport!.completed.filter(([a, b]) => ports.has(a) || ports.has(b));
  expect(pairs.length).toBeGreaterThan(0);
  for (const [u, v] of pairs) {
    const a = board.pads[u], b = board.pads[v];
    expect(a.role).toBe(b.role);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(7);
  }
});

test('the entire circuit respects local part settings at both ends of the stroke', () => {
  const { board, cam } = draw();
  const part = board.parts[board.assemblies![0].parts[0]];
  const map = pictureMap(cam, settings, pic, [board.hw, board.hh]);
  const [x, y] = apply(map.fromBoard, part.x, part.y);
  // Cover the original first terminal, leaving its partner and the strip centre outside the mask.
  const area = { ...wholePicture({ era: 1 }), pts: [x / pic.w, y / pic.h, 0.035, 0.035] };
  const scene = draw({ imageMasks: [area] });
  const local = scene.masks!.board!;
  expect(local.at('era', part.x, part.y)).toBe(1);
  for (const group of scene.board.assemblies!) for (const i of group.parts) {
    const p = scene.board.parts[i];
    expect(local.at('era', p.x, p.y)).toBeLessThan(1);
  }
  expect(draw({ imageMasks: [wholePicture({ smallParts: 0, mediumParts: 0, largeParts: 0 })] }).board.assemblies).toEqual([]);
  expect(draw({ partsOff: ['capacitors'] }).board.assemblies).toEqual([]);
});

test('classic placement rebuilds when a mask changes projected component height', () => {
  const low = draw({ imageMasks: [wholePicture({ heightScale: 0.25 })] });
  const tall = draw({ imageMasks: [wholePicture({ heightScale: 3 })] });
  expect(low.board).not.toBe(tall.board);
  expect(low.board.assemblies!.length).toBeGreaterThan(0);
  for (const g of tall.board.assemblies!) for (const i of g.parts) {
    const p = tall.board.parts[i];
    for (const dx of [-p.cx + 0.2, 0, p.cx - 0.2]) for (const dy of [-p.cy + 0.2, 0, p.cy - 0.2]) {
      const x = tall.cam.sx(p.x + dx, p.y + dy), y = tall.cam.sy(p.x + dx, p.y + dy, p.h * 3);
      expect(toneAt(tall.target, x, y) ?? 1).toBeLessThan(0.94);
    }
  }
});

test('dual-row chips at the end of a dark strip face a signal row along it, unless a rule turns them', () => {
  const wall = fixturePicture('lines-wallpaper');
  const wallSettings: Settings = { ...settings, image: wall.id, imageName: wall.name, zoom: 1, seed: 3 };
  const { board } = boardScene(wall, wallSettings, undefined, false, undefined, true);
  const turned = board.routingReport!.stripTurns!;
  expect(turned.length).toBeGreaterThan(0);
  for (const i of turned) {
    const part = board.parts[i];
    expect(['gull', 'dip', 'zif']).toContain(part.kind);
    // Signal rows on two opposite sides only.
    const outs = new Set(part.pads.map(k => board.pads[k].out).filter(o => o).map(o => `${Math.round(o![0])},${Math.round(o![1])}`));
    expect(outs.size).toBe(2);
  }
  // Some turned chip ends a corridor lane.
  const { start, end } = board.routingReport!.corridors!;
  const laneParts = new Set(board.routingReport!.completed.slice(start, end).flat().map(k => board.pads[k].part));
  expect(turned.some(i => laneParts.has(i))).toBe(true);
  // A rule's turn for chips wins over the stroke's.
  for (const turn of [0, 1]) {
    const ruled = boardScene(wall, { ...wallSettings, partRules: [{ type: 'chips', chance: 1, least: 0, most: 99, turn }] }, undefined, false, undefined, true).board;
    expect(ruled.routingReport!.stripTurns).toEqual([]);
  }
  // Below 400% Routing there are no strips, so nothing turns for one.
  expect(boardScene(wall, { ...wallSettings, routing: 4 }, undefined, false, undefined, true).board.routingReport?.stripTurns ?? []).toEqual([]);
}, 60000);
