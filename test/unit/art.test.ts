/**
 * Board art: reading SVGs without a DOM, laying the artwork on the board, and the board being
 * laid out round it: nothing placed, routed or lettered on the ground it keeps.
 */
import { describe, expect, test } from 'vitest';
import { parsePath, placeArt, readSvg, UnreadableArt, type ArtSource } from '@/art';
import { Camera } from '@/camera';
import { boardSize } from '@/board';
import { pictureMap } from '@/image-map';
import { render } from '@/render';
import { boardScene } from '@/scene';
import { REFERENCE_SETTINGS, type Settings } from '@/settings';
import { PICTURES } from '../support/pictures';
import { LOGO } from '../support/art';


const bounds = (pts: number[]) => {
  const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

describe('reading SVGs', () => {
  test('path data: relative moves, smooth curves, compact arc flags and closing', () => {
    const subs = parsePath('m10 10l5 0 0 5zM0 0c1 1 2 2 3 3s4 4 5 5q1 1 2 2t3 3a1 1 0 00.5.5');
    expect(subs).toHaveLength(2);
    expect(subs[0]).toMatchObject({ x: 10, y: 10, closed: true });
    expect(subs[0].steps).toEqual([[15, 10], [15, 15]]);
    // c, s, q, t become cubics; the arc ends where its flags and end point say.
    const last = subs[1].steps.at(-1)!;
    expect(last.slice(-2)).toEqual([13.5, 13.5]);
  });

  test('shapes, transforms, style sheets, use and knockouts', () => {
    const geo = readSvg(LOGO);
    // Plate, cut, stroked path, used dot; defs and text are not drawn.
    expect(geo.shapes.map((s) => [s.fill, s.stroke])).toEqual([['dark', null], ['light', null], [null, 'dark'], ['dark', null]]);
    // Centred, its longer side 1 long; the stroke counts towards its size.
    expect(geo.w).toBeCloseTo(1, 5);
    const all = geo.shapes.flatMap((s) => s.paths.flat());
    const [x0, , x1] = bounds(all);
    expect(x0).toBeGreaterThanOrEqual(-0.5 - 1e-9);
    expect(x1).toBeLessThanOrEqual(0.5 + 1e-9);
    // The plate sits in the left half, moved by its group; the dot by its use.
    const plate = bounds(geo.shapes[0].paths[0]);
    expect(plate[0]).toBeLessThan(-0.4);
    expect(plate[2]).toBeLessThan(0);
    const dot = bounds(geo.shapes[3].paths[0]);
    expect((dot[0] + dot[2]) / 2).toBeGreaterThan(0.35);
    // A stroke 6 units wide in a drawing about 200 across.
    expect(geo.shapes[2].width).toBeCloseTo(6 / 199, 2);
    expect(geo.shapes[2].closed).toEqual([true]);
  });

  test('refuses what it cannot draw', () => {
    expect(() => readSvg('hello')).toThrow(UnreadableArt);
    expect(() => readSvg('<svg><text>Hi</text></svg>')).toThrow(/outlines/);
    expect(() => readSvg('<svg><rect width="10" height="10" fill="none"/></svg>')).toThrow(UnreadableArt);
  });
});

const square = `<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`;

describe('on the board', () => {
  const pic = PICTURES.landscape();
  const set: Settings = { ...structuredClone(REFERENCE_SETTINGS), image: pic.id, imageName: pic.name, art: '0123456789abcdef', artX: 0.3, artY: 0.4, artSize: 0.3 };
  const cam = new Camera(set);
  const size = boardSize(cam, set, pic.w / pic.h);
  const map = pictureMap(cam, set, pic, size);

  test('lies where it is put, as big as asked, and keeps its clearance', () => {
    const art = placeArt(readSvg(square), set, map, size);
    const [x0, y0, x1, y1] = bounds(art.shapes[0].rings[0]);
    // Its middle is its place on the picture, mapped to the board.
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const ppm = 1 / Math.sqrt(Math.abs(map.toBoard[0] * map.toBoard[3] - map.toBoard[1] * map.toBoard[2]));
    expect(cx).toBeCloseTo(map.toBoard[0] * 0.3 * pic.w + map.toBoard[2] * 0.4 * pic.h + map.toBoard[4], 6);
    expect(cy).toBeCloseTo(map.toBoard[1] * 0.3 * pic.w + map.toBoard[3] * 0.4 * pic.h + map.toBoard[5], 6);
    const [vx0, vy0, vx1, vy1] = map.visible;
    expect(x1 - x0).toBeCloseTo((0.3 * Math.min(vx1 - vx0, vy1 - vy0)) / ppm, 4);
    expect(art.keep.covers(cx, cy)).toBe(true);
    expect(art.keep.covers(x1 + 0.3, cy)).toBe(true);
    expect(art.keep.covers(x1 + 1, cy)).toBe(false);
  });

  test('a quarter turn turns it anticlockwise', () => {
    const arrow = `<svg viewBox="0 0 20 2"><rect width="20" height="2"/></svg>`;
    const flat = bounds(placeArt(readSvg(arrow), set, map, size).shapes[0].rings[0]);
    const turned = bounds(placeArt(readSvg(arrow), { ...set, artTurn: 90 }, map, size).shapes[0].rings[0]);
    expect(flat[2] - flat[0]).toBeGreaterThan((flat[3] - flat[1]) * 5);
    expect(turned[3] - turned[1]).toBeGreaterThan((turned[2] - turned[0]) * 5);
  });
});

describe.each([
  ['copper', { artLayer: 'copper' } as Partial<Settings>],
  ['silkscreen, past the edge, turned', { artLayer: 'silk', boardEdge: false, artTurn: 30 } as Partial<Settings>],
])('a board laid out round art in %s', (_name, more) => {
  const pic = PICTURES.landscape();
  const art: ArtSource = { id: '0123456789abcdef', geometry: readSvg(LOGO) };
  const set: Settings = { ...structuredClone(REFERENCE_SETTINGS), image: pic.id, imageName: pic.name, art: art.id, artX: 0.45, artY: 0.5, artSize: 0.5, density: 1, routing: 2, ...more };
  const scene = boardScene(pic, set, undefined, false, art);
  const { board } = scene;
  const keep = board.art!.keep;

  test('carries the artwork', () => {
    expect(board.art?.layer).toBe(set.artLayer);
    expect(board.parts.length).toBeGreaterThan(10);
  });

  test('no part, pad, trace, via or lettering lies on it', () => {
    for (const p of board.parts) expect(keep.hits(p.x - p.cx + 0.01, p.y - p.cy + 0.01, p.x + p.cx - 0.01, p.y + p.cy - 0.01), p.ref).toBe(false);
    for (const v of board.vias) expect(keep.covers(v.x, v.y)).toBe(false);
    for (const t of board.traces)
      for (let i = 2; i < t.pts.length; i += 2)
        for (let k = 0; k <= 8; k++) {
          const x = t.pts[i - 2] + ((t.pts[i] - t.pts[i - 2]) * k) / 8, y = t.pts[i - 1] + ((t.pts[i + 1] - t.pts[i - 1]) * k) / 8;
          expect(keep.covers(x, y)).toBe(false);
        }
    for (const h of board.holes) expect(keep.covers(h.x, h.y)).toBe(false);
  });

  test('draws it, in its own layer', () => {
    const tally = new Map<string, number[][]>();
    render(scene, undefined, tally);
    expect(tally.get('artwork')?.length).toBeGreaterThan(10);
  });

  test('without the artwork on hand the board is laid out as if there were none', () => {
    const without = boardScene(pic, set).board;
    expect(without.art).toBeUndefined();
    const plain = boardScene(pic, { ...set, art: '' }).board;
    expect(JSON.stringify(without.parts)).toBe(JSON.stringify(plain.parts));
  });
});
