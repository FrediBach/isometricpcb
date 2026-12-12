/**
 * Whole drawings from pictures, as the worker makes them. Each case is checked against its
 * golden summary (`test/golden/<id>.json`) and against rules every drawing must keep.
 *
 * A golden that changes is not a failure in itself: it says the drawing changed. If the change
 * is meant, look at the SVGs written to `test/out/` (and the draw lab's PNGs and close-ups),
 * then accept it with `npm run test:update`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { TARGET_CELL } from '@/image-read';
import { coverage, likeness } from '@/image-tone';
import { layout, planDrawing } from '@/panels';
import { renderViews } from '@/views';
import type { Picture } from '@/picture';
import { render } from '@/render';
import { boardScene } from '@/scene';
import { REFERENCE_SETTINGS, PEN_NAMES, type Settings } from '@/settings';
import { newMask } from '@/image-masks';
import { newPin } from '@/image-pins';
import { validDecks } from '@/stack';
import { pinClock } from '../support/clock';
import { LOGO } from '../support/art';
import { readSvg } from '@/art';
import { fixturePicture, PICTURES } from '../support/pictures';

pinClock();

const OUT = path.resolve(import.meta.dirname, '../out');
mkdirSync(OUT, { recursive: true });

type Case = { circuits?: boolean; /** SVG laid on the board as art. */ art?: string; id: string; what: string; picture: () => Picture; more: Partial<Settings> };

const CASES: Case[] = [
  { id: 'astronaut', what: 'The app as it opens, with the photograph the labs use', picture: () => fixturePicture('astronaut'), more: {} },
  { id: 'logo-preserve', what: 'A transparent logo with its empty space kept blank', picture: () => fixturePicture('logo'), more: { imagePreserveSpace: true } },
  { id: 'circuit-art', circuits: true, what: 'Block lettering carried by components and copper', picture: () => fixturePicture('typographic-art'), more: { zoom: 4.55, bearing: 0, tilt: 70, imageFit: 'fit', boardName: 'PCB', pour: false } },
  { id: 'circuit-wallpaper', circuits: true, what: 'Crossing diagonal buses at print size', picture: () => fixturePicture('lines-wallpaper'), more: { zoom: 1, bearing: 0, tilt: 70, imageFit: 'fit', boardName: 'PCB' } },
  { id: 'gradient-fill', what: 'A gradient on a board running past the sheet, square on', picture: PICTURES.gradient, more: { boardEdge: false, bearing: 0 } },
  { id: 'disc-vintage', what: 'Through-hole parts: DIP chips, axial resistors, radial capacitors', picture: PICTURES.disc, more: { era: 1, zoom: 3 } },
  {
    id: 'landscape-steered',
    what: 'Masks and pins: a tinted, densely hatched patch without silkscreen, a power block, a processor, a USB socket and a hole',
    picture: PICTURES.landscape,
    more: {
      imageMasks: [
        { ...newMask('ellipse', [], 300, 200), pts: [0.3, 0.45, 0.18, 0.25], tint: { colour: '#202020', mode: 'Multiply', amount: 0.6 }, values: { silkscreen: 0, imageHatching: 1, density: 1 } },
        { ...newMask('polygon', [], 300, 200), id: 'm2', zone: 'power', values: { leads: 0, heightScale: 1.6 } },
      ],
      imagePins: [newPin('processor', [], 0.6, 0.4), { ...newPin('usbc', [], 1, 0.6), id: 'p2' }, { ...newPin('hole', [], 0.1, 0.1), id: 'p3' }],
    },
  },
  { id: 'board-art', art: LOGO, what: 'An SVG logo in the copper with a knockout, a stroke and a dot, the board laid out round it', picture: PICTURES.landscape, more: { artX: 0.45, artY: 0.5, artSize: 0.45, artTurn: 10, density: 0.5 } },
  { id: 'views', what: 'Views: the whole board, then 2× and 5× round one spot, a sheet each', picture: PICTURES.disc, more: { panelMode: 'views', views: [{ x: 0.5, y: 0.5, zoom: 1 }, { x: 0.4, y: 0.6, zoom: 2 }, { x: 0.4, y: 0.6, zoom: 5 }] } },
  {
    id: 'stack-tower',
    what: 'A tower of two decks on headers and posts over the astronaut, the whole board in view',
    picture: () => fixturePicture('astronaut'),
    more: { stacking: 'custom', decks: validDecks([{ id: 'd1', on: -1, size: [0.6, 0.6], at: [0.45, 0.5] }, { id: 'd2', on: 0, size: [0.55, 0.5], at: [0.5, 0.5] }]) },
  },
  {
    id: 'stack-modules',
    what: 'A processor module on a mezzanine beside a castellated radio module, sited by the picture, the board past the sheet',
    picture: PICTURES.landscape,
    more: { boardEdge: false, stacking: 'custom', decks: validDecks([{ id: 'cpu', on: -1, role: 'processor' }, { id: 'rf', on: -1, role: 'radio' }]) },
  },
  { id: 'cross-panels', what: 'Bright lines as buses, over two sheets, humanized', picture: PICTURES.cross, more: { panelCols: 2, humanize: 0.5, contours: 1 } },
];

type Sheet = { svg: string; pens: number[][][]; sheet: [number, number]; likeness: number; tally: Map<string, number[][]>; counts: Record<string, number> };

function draw(c: Case): Sheet {
  const pic = c.picture();
  const set: Settings = { ...structuredClone(REFERENCE_SETTINGS), image: pic.id, imageName: pic.name, ...c.more };
  const art = c.art ? { id: 'a0a0a0a0a0a0a0a0', geometry: readSvg(c.art) } : undefined;
  const scene = boardScene(pic, art ? { ...set, art: art.id } : set, undefined, c.circuits, art);
  const tally = new Map<string, number[][]>();
  // As the worker does: views draw a sheet each, and are scored on the 1× drawing.
  const sheets = layout(set);
  const views = sheets.mode === 'views' ? renderViews(scene, sheets, () => {}, tally) : null;
  const drawing = views?.base ?? render(scene, undefined, tally);
  const { svg } = planDrawing(views?.pens ?? drawing.pens, set, views ? sheets : scene.cam.layout);
  const t = scene.target;
  const cov = coverage(drawing.pens, { x0: t.x0, y0: t.y0, cell: TARGET_CELL, W: t.W, H: t.H }, set.penWidth, set.mono);
  return { svg, pens: views?.pens ?? drawing.pens, sheet: views ? sheets.wall : scene.cam.sheet, likeness: likeness(cov, t, set, t.paper - t.dark).likeness.score, tally, counts: { ...drawing.counts } };
}

const length = (lines: number[][]) => lines.reduce((sum, l) => { for (let i = 2; i < l.length; i += 2) sum += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]); return sum; }, 0);

/** What a golden records: counts, and each pen's and feature's strokes and ink to the 10 mm. */
function summary(s: Sheet) {
  const pens = Object.fromEntries(s.pens.map((lines, i) => [PEN_NAMES[i], { strokes: lines.length, ink: Math.round(length(lines) / 10) * 10 }]));
  const features = Object.fromEntries([...s.tally].sort(([a], [b]) => a.localeCompare(b)).map(([name, lines]) => [name, { strokes: lines.length, ink: Math.round(length(lines) / 10) * 10 }]));
  return { counts: s.counts, pens, features };
}

const sheets = new Map<string, Sheet>();

describe.each(CASES)('$id', (c) => {
  let s: Sheet;
  beforeAll(() => {
    s = draw(c);
    sheets.set(c.id, s);
    writeFileSync(path.join(OUT, `${c.id}.svg`), s.svg);
  });

  test(`matches its golden: ${c.what}`, async () => {
    await expect(`${JSON.stringify(summary(s), null, 2)}\n`).toMatchFileSnapshot(`../golden/${c.id}.json`);
  });

  test('every stroke is finite and lies on the sheet', () => {
    const [W, H] = s.sheet;
    for (const pen of s.pens)
      for (const l of pen)
        for (let i = 0; i < l.length; i += 2) {
          expect(Number.isFinite(l[i]) && Number.isFinite(l[i + 1])).toBe(true);
          expect(l[i] >= -0.01 && l[i] <= W + 0.01 && l[i + 1] >= -0.01 && l[i + 1] <= H + 0.01).toBe(true);
        }
  });

  test('it looks more like its picture than blank paper does', () => {
    expect(s.likeness).toBeGreaterThan(0.1);
  });

  test('every pen but the package pen draws something, and the margin carries its notes', () => {
    for (const k of [0, 1, 2, 4]) expect(s.pens[k].length).toBeGreaterThan(0);
    expect(s.svg).toContain('Floating Input');
  });
});

test('drawing is repeatable, and earlier drawings leave nothing behind', () => {
  const first = sheets.get('astronaut')!;
  const again = draw(CASES[0]);
  expect(again.svg === first.svg).toBe(true);
});
