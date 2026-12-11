import { describe, expect, test } from 'vitest';
import { boardOutline, boardSize, HEADROOM, THICKNESS, type Part } from '@/board';
import { Camera } from '@/camera';
import { footprint } from '@/footprints';
import { KINDS } from '../../lab/package-cases';
import { ringArea } from '@/geo';
import { model } from '@/models';
import { partType } from '@/part-types';
import { COPPER, REFERENCE_SETTINGS, type Settings } from '@/settings';

const set = (more: Partial<Settings> = {}): Settings => ({ ...structuredClone(REFERENCE_SETTINGS), ...more });

describe('the board fits the sheet', () => {
  test.each([
    [0, 45, 1.5],
    [30, 45, 1],
    [45, 35, 0.6],
    [120, 60, 2.2],
    [300, 25, 1.3],
  ])('turned %i°, tilted %i°, %f long for wide', (bearing, tilt, aspect) => {
    const s = set({ bearing, tilt });
    const cam = new Camera(s);
    const [hw, hh] = boardSize(cam, s, aspect);
    expect(hw / hh).toBeCloseTo(aspect, 5);
    const [x0, y0, x1, y1] = cam.rect;
    // Every corner, top and underside, lies in the drawing area, with room above for tall parts.
    const lift = HEADROOM * 0.5 * cam.ca * cam.s;
    for (const [x, y] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
      expect(cam.sx(x, y)).toBeGreaterThanOrEqual(x0 - 1e-6);
      expect(cam.sx(x, y)).toBeLessThanOrEqual(x1 + 1e-6);
      expect(cam.sy(x, y, -THICKNESS)).toBeLessThanOrEqual(y1 + 1e-6);
      expect(cam.sy(x, y, 0) - lift).toBeGreaterThanOrEqual(y0 - 1e-6);
    }
    // And it is as large as it can be: one constraint is tight.
    const spanX = Math.max(...[[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => Math.abs(cam.sx(x, y) - cam.cx)));
    const spanY = Math.max(...[[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => Math.abs(cam.sy(x, y, 0) - cam.cy)));
    expect(Math.max(spanX / ((x1 - x0) / 2), spanY / ((y1 - y0) / 2))).toBeGreaterThan(0.85);
  });

  test('without its edge, the board runs past the drawing on every side', () => {
    const s = set({ boardEdge: false });
    const cam = new Camera(s);
    const [hw, hh] = boardSize(cam, s);
    for (const [x, y] of cam.footprint()) {
      expect(Math.abs(x)).toBeLessThan(hw);
      expect(Math.abs(y)).toBeLessThan(hh);
    }
  });

  test('its outline runs counter-clockwise with round corners', () => {
    const ring = boardOutline(50, 30, 3);
    expect(ringArea(ring)).toBeGreaterThan(0);
    expect(ringArea(ring)).toBeCloseTo(100 * 60 - (4 - Math.PI) * 9, 0);
  });
});


test('each terminal position has its own screw above its pad', () => {
  const s = set(), size = [3], f = footprint('terminal', size);
  const part: Part = { kind: 'terminal', ref: 'J1', x: 0, y: 0, rot: 0, cx: f.hl, cy: f.hw, h: f.h, seed: 1, size, pads: [] };
  const solid = model({ cam: new Camera(s), set: s, sun: [0, 1] }, part);
  const screws = solid.lines.filter(l => l.closed && l.layer === 'connectors' && l.pts.length > 12 && l.pts[2] >= f.h);
  const centres = screws.map(l => {
    const ys = l.pts.filter((_, i) => i % 3 === 1);
    return (Math.max(...ys) + Math.min(...ys)) / 2;
  });
  expect(centres).toHaveLength(f.pads.length);
  f.pads.forEach((pad, i) => expect(centres[i]).toBeCloseTo(pad.b));
});

test('each standing TO-220 heat sink fits behind the tab inside its courtyard', () => {
  const s = set({ heatsinks: true }), cam = new Camera(s), f = footprint('to220', []);
  for (const seed of [6, 1, 2]) {
    const part: Part = { kind: 'to220', size: [], ref: 'U1', x: 0, y: 0, rot: 0, cx: f.hl, cy: f.hw, h: f.h, seed, pads: [], sink: true };
    const sink = model({ cam, set: s, sun: [0, 1] }, part).lines.filter(l => l.layer === 'heatsinks');
    expect(sink.length).toBeGreaterThan(0);
    for (const { pts } of sink) for (let i = 0; i < pts.length; i += 3) {
      expect(Math.abs(pts[i])).toBeLessThanOrEqual(f.hl);
      expect(Math.abs(pts[i + 1])).toBeLessThanOrEqual(f.hw);
    }
  }
});

test('all eight fluorescent digits still show lit segments at board scale', () => {
  const s = set({ zoom: 1, bearing: 0, topHatch: false }), f = footprint('vfd', []);
  const part: Part = { kind: 'vfd', ref: 'DS1', x: 0, y: 0, rot: 0, cx: f.hl, cy: f.hw, h: f.h, seed: 1, size: [], pads: [] };
  const solid = model({ cam: new Camera(s), set: s, sun: [0, 1] }, part);
  const lit = solid.lines.filter(l => l.pen === COPPER);
  expect(lit.every(l => !l.closed && l.pts.length === 6)).toBe(true);
  const cell = 5.5;
  const digits = lit.map(l => Math.floor((l.pts[0] + l.pts[3]) / (2 * cell) + 4));
  expect(new Set(digits).size).toBe(8);
});

describe.each(KINDS)('%s %j', (kind, size) => {
  const f = footprint(kind, size);

  test('it belongs to a type of component that can be switched off', () => {
    expect(partType(kind, size)).toBeDefined();
  });

  test('its pads lie within its courtyard', () => {
    expect(f.pads.length).toBeGreaterThan(0);
    for (const p of f.pads) {
      expect(Math.abs(p.a) + p.ha).toBeLessThanOrEqual(f.hl + 1e-6);
      expect(Math.abs(p.b) + p.hb).toBeLessThanOrEqual(f.hw + 1e-6);
    }
  });

  test.each([0, 1, 2, 3] as const)('turned %i quarters, it draws as a solid within its courtyard', (rot) => {
    const s = set({ heatsinks: true });
    const cam = new Camera(s);
    const [cx, cy] = rot % 2 ? [f.hw, f.hl] : [f.hl, f.hw];
    const part: Part = { kind, ref: 'X1', x: 3, y: -2, rot, cx, cy, h: f.h, seed: 7, size, pads: [], fill: 0.7 };
    const solid = model({ cam, set: s, sun: [0.7, 0.7] }, part);
    const pts = [...solid.faces.flat(2), ...solid.lines.flatMap((l) => l.pts)];
    if (kind !== 'tp') expect(solid.faces.length).toBeGreaterThan(0);
    expect(pts.every(Number.isFinite)).toBe(true);
    // A heat sink may stand a little wider than the package it cools; connectors stand out over the edge.
    for (let i = 0; i < pts.length; i += 3) {
      expect(Math.abs(pts[i] - 3)).toBeLessThanOrEqual(cx + 2.5);
      expect(Math.abs(pts[i + 1] + 2)).toBeLessThanOrEqual(cy + 2.5);
    }
  });
});
