import { expect, test } from 'vitest';
import { boardOutline, type Board, type Plan, type Text } from '@/board';
import { Camera } from '@/camera';
import { pointInRing } from '@/geo';
import { readImage } from '@/image-read';
import { render } from '@/render';
import { letter } from '@/lettering';
import { REFERENCE_SETTINGS } from '@/settings';
import { boardTitle, SILK_EDGE, silkscreen } from '@/silk';

/** A bare plan whose outer cells run beyond the physical board. */
function bareBoard(hw: number, hh: number) {
  const cell = 8, W = Math.ceil(hw * 2 / cell), H = Math.ceil(hh * 2 / cell);
  const values = new Float32Array(W * H);
  const plan: Plan = {
    W, H, cell, x0: -W * cell / 2, y0: -H * cell / 2,
    zone: new Uint8Array(W * H), weight: values.slice().fill(1), fill: values, tone: values, pour: values,
  };
  return { hw, hh, r: 8, plan, parts: [], holes: [], fiducials: [], vias: [], traces: [] };
}

/** Vertices of a centred line on the board, with the lettering's downward y turned up. */
function vertices(t: Text): [number, number][] {
  const points: [number, number][] = [];
  for (const line of letter(t.text, 0, 0, { h: t.h, track: 0.3, align: t.align, dir: [t.dx, t.dy] }))
    for (let i = 0; i < line.length; i += 2) points.push([t.x + line[i], t.y - line[i + 1]]);
  return points;
}

test.each([0, 180])('both lines fit at a rounded board edge, turned %i°', (bearing) => {
  const cam = new Camera({ ...REFERENCE_SETTINGS, bearing, zoom: 2 });
  const board = bareBoard(35, 18);
  // Only the band along one edge is bare, including the partial row past the edge.
  board.plan.zone.fill(1, board.plan.W * 2);
  const area = silkscreen(board, cam, 'ÉTCH (Q)', 9, false).titleArea!;
  const text = boardTitle(area, cam, () => true);
  expect(text.map(t => t.text)).toEqual(['ÉTCH (Q)', 'REV E · 2022']);
  const inner = boardOutline(board.hw - SILK_EDGE, board.hh - SILK_EDGE, board.r - SILK_EDGE);
  const [title, rev] = text.map(t => {
    expect(t.dx * cam.cb).toBeGreaterThan(0);
    return vertices(t).map(([x, y]) => {
      expect(pointInRing(x, y, inner)).toBe(true);
      return cam.sy(x, y, 0);
    });
  });
  expect(Math.max(...title)).toBeLessThan(Math.min(...rev));
});

test.each([0, 180])('a clear patch above the bottom border wins over a wider edge strip at %i°', (bearing) => {
  const cam = new Camera({ ...REFERENCE_SETTINGS, bearing, tilt: 70, zoom: 1.5 });
  const board = bareBoard(72, 56);
  const area = silkscreen(board, cam, 'Art Circuit', 9, false).titleArea!;
  const edge = cam.sy(0, bearing === 0 ? -40 : 40, 0);
  const inStrip = (_l: number, top: number) => top >= edge - 1e-6;
  const strip = boardTitle(area, cam, inStrip);
  expect(strip).toHaveLength(2);
  for (const t of strip) expect(cam.sy(t.x, t.y, 0)).toBeGreaterThan(edge);

  const text = boardTitle(area, cam, (l, t, r, b) => inStrip(l, t) ||
    (l >= cam.cx - 31 && r <= cam.cx + 31 && t >= cam.cy - 18 && b <= cam.cy + 18));
  expect(text).toHaveLength(2);
  for (const [x, y] of text.flatMap(vertices)) expect(Math.abs(cam.cy - cam.sy(x, y, 0))).toBeLessThan(18);
});

test('a board running past two sheets puts the whole title block inside one printable panel', () => {
  const cam = new Camera({ ...REFERENCE_SETTINGS, bearing: 154, zoom: 3, panelCols: 2, panelGap: 12 });
  const board = bareBoard(220, 130);
  // Blank ground beyond the picture can still be lettered inside a printable panel.
  board.plan.weight.fill(0);
  const area = silkscreen(board, cam, 'Art Circuit', 9, false).titleArea!;
  const text = boardTitle(area, cam, () => true);
  expect(text).toHaveLength(2);
  const panels = new Set(text.flatMap(vertices).map(([x, y]) => cam.panelAtGround(x, y)));
  expect(panels.size).toBe(1);
  expect(panels.has(-1)).toBe(false);
});

test('both complete lines move clear of a trace and preserved paper in the rendered drawing', () => {
  const set = { ...REFERENCE_SETTINGS, bearing: 0, zoom: 2, imagePreserveSpace: true };
  const cam = new Camera(set);
  const bare = bareBoard(35, 18);
  const board: Board = {
    ...bare, thickness: 1.6, edge: true, pads: [], pour: [], outline: boardOutline(35, 18, 8),
    traces: [{ pts: [0, -18, 0, 18], width: 1, net: 1 }],
    ...silkscreen(bare, cam, 'Art Circuit', 9, false),
  };
  const pic = { id: 'white', name: '', w: 1, h: 1, rgba: new Uint8ClampedArray(4).fill(255) };
  const target = readImage(pic, set, cam.rect);
  for (let j = 0; j < target.H; j++) for (let i = 0; i < target.W; i++)
    target.weight[j * target.W + i] = target.x0 + i * target.cell < cam.cx ? 0 : 1;
  const tally = new Map<string, number[][]>();
  render({ set, cam, target, board }, undefined, tally);
  const strokes = tally.get('designators') ?? [];
  const count = (s: string) => letter(s, 0, 0, { h: 1 }).length;
  expect(strokes).toHaveLength(count('ART CIRCUIT') + count('REV E · 2022'));
  for (const line of strokes) for (let i = 0; i < line.length; i += 2)
    expect(line[i]).toBeGreaterThan(cam.sx(0.5, 0));
});
