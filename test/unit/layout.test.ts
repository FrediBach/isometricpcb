/**
 * The rules every board laid out from a picture keeps, whatever the picture: the plausibility
 * that makes it look like a board that could be made. See docs/board-rules.md.
 */
import { describe, expect, test } from 'vitest';
import type { Board } from '@/board';
import { footprint } from '@/footprints';
import { boardScene } from '@/scene';
import { DEFAULT_SETTINGS, REFERENCE_SETTINGS, type Settings } from '@/settings';
import { newMask } from '@/image-masks';
import { newPin, type PinKindId } from '@/image-pins';
import { EXOTIC_TYPE_IDS } from '@/part-types';
import { fixturePicture, PICTURES } from '../support/pictures';

const set = (pic: { id: string; name: string }, more: Partial<Settings> = {}): Settings => ({ ...structuredClone(REFERENCE_SETTINGS), image: pic.id, imageName: pic.name, ...more });

/** Masks and pins of every stage: a dense through-hole patch, a power block, parts, connectors, a hole and a seed. */
const STEERED: Partial<Settings> = {
  imageMasks: [
    { ...newMask('ellipse', [], 300, 200), pts: [0.3, 0.4, 0.2, 0.25], values: { density: 1, era: 1, buses: 1 } },
    { ...newMask('rect', [], 300, 200), id: 'm2', pts: [0.75, 0.65, 0.15, 0.2], zone: 'power', values: { pour: 0 } },
  ],
  imagePins: [
    newPin('processor', [], 0.5, 0.5),
    { ...newPin('header', [], 0.2, 0.3), id: 'p2' },
    { ...newPin('usbc', [], 1, 0.5), id: 'p3' },
    { ...newPin('rj45', [], 0.5, 0), id: 'p4' },
    { ...newPin('hole', [], 0.1, 0.9), id: 'p5' },
    { ...newPin('passives', [], 0.3, 0.7), id: 'p6' },
    { ...newPin('seed', [], 0.6, 0.3, 4242), id: 'p7' },
  ],
};

/** A pin for every exotic part. */
const EXOTIC_PINS: PinKindId[] = ['valve', 'nixies', 'vfd', 'airVariable', 'coreMemory', 'airCoil', 'bareDie', 'dekatrons', 'relay', 'crystalDetector', 'ferriteRod'];

/** The app's own defaults, so a new drawing keeps the rules too. */
const { image: _image, imageName: _imageName, ...APP } = DEFAULT_SETTINGS;

const CASES: [string, () => ReturnType<typeof fixturePicture>, Partial<Settings>][] = [
  ['astronaut', () => fixturePicture('astronaut'), {}],
  ['astronaut, app defaults', () => fixturePicture('astronaut'), APP],
  ['landscape, app defaults', PICTURES.landscape, APP],
  ['astronaut, long routing', () => fixturePicture('astronaut'), { routing: 12 }],
  ['gradient', PICTURES.gradient, { bearing: 0 }],
  ['disc, through-hole', PICTURES.disc, { era: 1, zoom: 3 }],
  ['disc, through-hole supply branches', PICTURES.disc, { era: 1, zoom: 3, routing: 12 }],
  ['stripes, past the edge', PICTURES.stripes, { boardEdge: false }],
  ['landscape, dense and close', PICTURES.landscape, { density: 1, zoom: 4, routing: 2 }],
  ['landscape, masks and pins', PICTURES.landscape, STEERED],
  ['stripes, masks and pins past the edge', PICTURES.stripes, { ...STEERED, boardEdge: false }],
  ['astronaut, tuned buses, wide traces', () => fixturePicture('astronaut'), { meanders: 1, bundling: 1, traceWidth: 1.6, routing: 2, buses: 1 }],
  ['landscape, curved and close', PICTURES.landscape, { traceCorners: 'curved', meanders: 1, zoom: 4, routing: 2 }],
  ['astronaut, every exotic type, app defaults', () => fixturePicture('astronaut'), { ...APP, exotics: [...EXOTIC_TYPE_IDS] }],
  ['landscape, component rules and a masked rule', PICTURES.landscape, { exotics: ['valves'], partRules: [{ type: 'chips', chance: 3, least: 3, most: 12, turn: 0.3 }, { type: 'capacitors', chance: 0.4, least: 0, most: 99 }, { type: 'valves', chance: 2, least: 0, most: 99 }, { type: 'connectors', chance: 1, least: 0, most: 99, turn: 0 }, { type: 'headers', chance: 1, least: 0, most: 99, turn: 1 }], imagePins: [newPin('ferriteRod', [], 0.7, 0.3), { ...newPin('usbc', [], 1, 0.5), id: 'p2' }], imageMasks: [{ ...newMask('ellipse', [], 300, 200), pts: [0.4, 0.5, 0.25, 0.3], rules: [{ type: 'leds', chance: 4, least: 0, most: 99, turn: 1 }, { type: 'chips', chance: 0, least: 0, most: 99 }] }] }],
  ['landscape, exotic pins, through-hole', PICTURES.landscape, { era: 1, exotics: ['airCoils', 'bareDies'], imagePins: EXOTIC_PINS.map((kind, i) => ({ ...newPin(kind, [], 0.15 + (i % 4) * 0.23, 0.2 + Math.floor(i / 4) * 0.3), id: `x${i}` })) }],
];

/** Whether two segments cross at a point inside both. */
function cross(a: number[], b: number[]): boolean {
  const [ax, ay, bx, by] = a, [cx, cy, dx, dy] = b;
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6;
}

describe.each(CASES)('%s', (_name, picture, more) => {
  const pic = picture();
  const s = set(pic, more);
  const board: Board = boardScene(pic, s).board;

  test('has parts, pads, traces and vias', () => {
    expect(board.parts.length).toBeGreaterThan(3);
    expect(board.traces.length).toBeGreaterThan(3);
    expect(board.vias.length).toBeGreaterThan(3);
  });

  test('parts are turned by quarter turns and their courtyards never overlap', () => {
    const p = board.parts;
    for (let i = 0; i < p.length; i++) {
      expect([0, 1, 2, 3]).toContain(p[i].rot);
      for (let j = i + 1; j < p.length; j++) {
        const overlap = Math.abs(p[i].x - p[j].x) < p[i].cx + p[j].cx - 0.01 && Math.abs(p[i].y - p[j].y) < p[i].cy + p[j].cy - 0.01;
        expect(overlap, `${p[i].ref} and ${p[j].ref}`).toBe(false);
      }
    }
  });

  test('parts stay on the board, but connectors, which stand out over its edge by a little', () => {
    for (const p of board.parts) {
      const over = p.face ? 3.01 : -0.79;
      expect(Math.abs(p.x) + p.cx, p.ref).toBeLessThanOrEqual(board.hw + over);
      expect(Math.abs(p.y) + p.cy, p.ref).toBeLessThanOrEqual(board.hh + over);
    }
  });

  test('connectors face out over the edge they stand on', () => {
    for (const p of board.parts.filter((q) => q.face)) {
      const [fx, fy] = p.face!;
      const reach = fx ? board.hw - Math.abs(p.x) : board.hh - Math.abs(p.y);
      expect(reach).toBeLessThan(fx ? p.cx + 1 : p.cy + 1);
      expect(Math.sign(fx ? p.x : p.y)).toBe(Math.sign(fx || fy));
    }
  });

  test('designators are unique and carry their kind of part', () => {
    const refs = board.parts.map((p) => p.ref);
    expect(new Set(refs).size).toBe(refs.length);
    for (const p of board.parts) expect(p.ref).toMatch(new RegExp(`^${footprint(p.kind, p.size).prefix}\\d+$`));
  });

  test('traces run at multiples of 45° but where they leave a pad or curve, stay on the board and never cross', () => {
    const segs: { net: number; s: number[] }[] = [];
    for (const t of board.traces) {
      const n = t.pts.length / 2;
      for (let i = 1; i < n; i++) {
        const s = [t.pts[i * 2 - 2], t.pts[i * 2 - 1], t.pts[i * 2], t.pts[i * 2 + 1]];
        expect(Math.abs(s[2]) <= board.hw && Math.abs(s[3]) <= board.hh).toBe(true);
        // The first and last steps run into a pad's centre, off the grid.
        if (i === 1 || i === n - 1) continue;
        segs.push({ net: t.net, s });
        if (more.traceCorners === 'curved') continue;
        const a = Math.atan2(s[3] - s[1], s[2] - s[0]) / (Math.PI / 4);
        expect(Math.abs(a - Math.round(a))).toBeLessThan(1e-6);
      }
    }
    // Two traces of different nets never cross; checked on a sample to keep this quick.
    const sample = segs.filter((_, i) => i % Math.max(1, Math.floor(segs.length / 600)) === 0);
    for (let i = 0; i < sample.length; i++)
      for (let j = i + 1; j < sample.length; j++)
        if (sample[i].net !== sample[j].net) expect(cross(sample[i].s, sample[j].s)).toBe(false);
  });

  test('vias keep clear of each other', () => {
    const v = board.vias;
    for (let i = 0; i < v.length; i++)
      for (let j = i + 1; j < v.length; j++) expect(Math.hypot(v[i].x - v[j].x, v[i].y - v[j].y)).toBeGreaterThan((v[i].d + v[j].d) / 2);
  });

  test('the same settings lay out the same board, and another seed another', () => {
    const again = boardScene(pic, { ...s, seed: s.seed + 1 }).board;
    const back = boardScene(pic, { ...s }).board;
    const key = (b: Board) => JSON.stringify(b.parts.map((p) => [p.kind, p.x, p.y, p.rot]));
    expect(key(back)).toBe(key(board));
    expect(key(again)).not.toBe(key(board));
  });
});

test('a darker picture lays down a busier board', () => {
  const light = PICTURES.gradient();
  const plain = (v: number) => ({ ...light, id: `plain-${v}`, rgba: new Uint8ClampedArray(light.rgba.length).map((_, i) => (i % 4 === 3 ? 255 : v)) });
  // Flat pictures keep how light they are, so one is light and the other dark.
  const ink = (b: Board) => b.parts.length + b.traces.length + b.plan.fill.reduce((a, f) => a + f, 0) + b.plan.pour.reduce((a, f) => a + f, 0);
  const pale = boardScene(plain(230), set(plain(230))).board;
  const dark = boardScene(plain(40), set(plain(40))).board;
  expect(ink(dark)).toBeGreaterThan(ink(pale) * 2);
});
