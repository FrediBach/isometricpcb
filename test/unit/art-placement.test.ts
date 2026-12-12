import { expect, test } from 'vitest';
import { readSvg } from '@/art';
import { render } from '@/render';
import { boardScene, type Scene } from '@/scene';
import { COPPER, LINEWORK, REFERENCE_SETTINGS, SILK, type MotifSettings } from '@/settings';
import { set } from '../support/board-rules';
import { PICTURES } from '../support/pictures';

const pic = PICTURES.gradient();
const base = set(pic, { sheet: 'a4', zoom: 3, bearing: 0, tilt: 70, likeness: 0, pour: false });
const auto: MotifSettings = { ...REFERENCE_SETTINGS.motif, mode: 'auto' };

/** Which pens actually received the artwork, as distinct from the surrounding board. */
function artPens(scene: Scene) {
  const tally = new Map<string, number[][]>();
  const { pens } = render(scene, undefined, tally);
  const strokes = new Set(tally.get('artwork'));
  return pens.flatMap((lines, i) => lines.some((line) => strokes.has(line)) ? [i] : []);
}

test('generated art starts off and changing its inactive controls leaves the layout alone', () => {
  const plain = boardScene(pic, base).board;
  expect(plain.art).toBeUndefined();
  expect(boardScene(pic, { ...base, motif: { ...base.motif, id: 'cat', x: 0.25 } }).board).toBe(plain);
});

test('Auto stays on one sheet and hands the same illustration and lettering to Manual', () => {
  const settings = { ...base, panelCols: 2, boardEdge: false, bearing: 135, motif: auto };
  const { board, cam } = boardScene(pic, settings);
  const { settings: chosen, frame } = board.art!.motif!;
  const panel = cam.panelAtGround(frame[0], frame[1]);
  expect(panel).toBeGreaterThanOrEqual(0);
  for (let i = 2; i < frame.length; i += 2) expect(cam.panelAtGround(frame[i], frame[i + 1])).toBe(panel);
  expect(chosen.mode).toBe('manual');
  const manual = boardScene(pic, { ...settings, motif: chosen }).board;
  expect(manual.art!.shapes).toEqual(board.art!.shapes);
  expect(manual.parts).toEqual(board.parts);

  const rerolled = boardScene(pic, { ...settings, seed: 42 }).board.art!.motif!.settings;
  expect([rerolled.id, rerolled.variation]).not.toEqual([chosen.id, chosen.variation]);
  expect(boardScene(pic, settings).board.art!.motif!.settings).toEqual(chosen);
});

test('Auto respects highlighted paper even without routing, and omits the note if no ground is free', () => {
  const settings = { ...base, routing: 0, motif: auto, imagePreserveSpace: true };
  const left = boardScene(pic, settings).board.art!.motif!.settings;
  expect(left.x).toBeLessThan(0.5);
  const right = boardScene(pic, { ...settings, imageHighlight: 0.5 }).board.art!.motif!.settings;
  expect(right.x).toBeGreaterThan(0.5);
  expect(boardScene(pic, { ...settings, imageHighlight: 0 }).board.art).toBeUndefined();
});

test('Auto moves away from a supplied SVG and the board keeps clear of both designs', () => {
  const { x, y, layer } = boardScene(pic, { ...base, motif: auto }).board.art!.motif!.settings;
  const svg = { id: '0123456789abcdef', geometry: readSvg('<svg><rect width="10" height="10"/></svg>') };
  const scene = boardScene(pic, {
    ...base, motif: auto, art: svg.id, artX: x, artY: y, artSize: 0.2, artLayer: layer === 'silk' ? 'copper' : 'silk',
  }, undefined, false, svg);
  const { board } = scene;
  const { keep, motif } = board.art!;
  const { frame, settings } = motif!;
  expect([settings.x, settings.y]).not.toEqual([x, y]);
  expect(keep.covers((x - 0.5) * 2 * board.hw, (0.5 - y) * 2 * board.hh)).toBe(true);
  expect(keep.covers((frame[0] + frame[4]) / 2, (frame[1] + frame[5]) / 2)).toBe(true);
  expect(board.parts.some((p) => keep.hits(p.x - p.cx + 0.01, p.y - p.cy + 0.01, p.x + p.cx - 0.01, p.y + p.cy - 0.01))).toBe(false);
  for (const p of [...board.holes, ...board.vias, ...board.pads]) expect(keep.covers(p.x, p.y)).toBe(false);
  const onTrace = board.traces.some(({ pts }) => {
    for (let i = 2; i < pts.length; i += 2) {
      const dx = pts[i] - pts[i - 2], dy = pts[i + 1] - pts[i - 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.25));
      for (let j = 0; j <= steps; j++) if (keep.covers(pts[i - 2] + dx * j / steps, pts[i - 1] + dy * j / steps)) return true;
    }
    return false;
  });
  expect(onTrace).toBe(false);
  expect(artPens(scene)).toEqual([COPPER, SILK]);
});

test('manual positioning, size, turn and pen changes reach the rendered artwork', () => {
  const motif: MotifSettings = { ...auto, mode: 'manual', id: 'scope', message: 'CHECK THE PULSE', size: 0.2 };
  const first = boardScene(pic, { ...base, motif });
  expect(artPens(first)).toEqual([SILK]);
  const renamed = boardScene(pic, { ...base, motif: { ...motif, message: 'ALIVE' } });
  expect(renamed.board.art!.shapes[1].lines).not.toEqual(first.board.art!.shapes[1].lines);
  const moved = boardScene(pic, { ...base, motif: { ...motif, size: 0.4, x: 0.3, y: 0.7, turn: 90, line: 2, layer: 'copper' } });
  const a = first.board.art!, b = moved.board.art!;
  const from = a.motif!.frame, to = b.motif!.frame;
  expect((to[0] + to[4]) / 2).toBeCloseTo(-0.4 * moved.board.hw);
  expect((to[1] + to[5]) / 2).toBeCloseTo(-0.4 * moved.board.hh);
  expect(to[3] - to[1]).toBeCloseTo((from[2] - from[0]) * 2);
  expect(b.shapes[0].width).toBeGreaterThan(a.shapes[0].width);
  expect(artPens(moved)).toEqual([COPPER]);
  expect(artPens({ ...moved, set: { ...moved.set, customLayerPens: true, layerPens: { artwork: LINEWORK } } })).toEqual([LINEWORK]);
});
