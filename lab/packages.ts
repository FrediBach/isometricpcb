/** Draw each seeded construction through the worker's renderer, including its pads and hidden lines. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { boardOutline, type Board, type Pad, type Part, type Plan } from '@/board';
import { Camera } from '@/camera';
import { CHIPS, GULLS } from '@/footprints';
import { readImage } from '@/image-read';
import { packageStyle } from '@/package-style';
import { addPart } from '@/place';
import { pathData } from '@/plot';
import { render } from '@/render';
import { REFERENCE_SETTINGS, type Settings } from '@/settings';
import { packageCases } from './package-cases';

const views = [
  { zoom: 1, detail: 0.25, penWidth: 2, label: 'Broad pen' },
  { zoom: 1, detail: 0.5, penWidth: 0.35, label: 'Half detail' },
  ...[1, 1.5, 2, 3, 4.5, 6, 8].map(zoom => ({ zoom, detail: 1, penWidth: 0.35, label: zoom + '×' })),
  { zoom: 8, detail: 2, penWidth: 0.1, label: 'Fine pen' },
];
const grey = { id: 'package', name: 'Package', w: 1, h: 1, rgba: new Uint8ClampedArray([128, 128, 128, 255]) };
const plan: Plan = { x0: -100, y0: -100, cell: 200, W: 1, H: 1, zone: new Uint8Array(1), fill: new Float32Array(1),
  tone: new Float32Array(1), weight: new Float32Array(1), pour: new Float32Array(1) };

/** A cropped SVG of one component, drawn with its copper lands and its seed pinned. */
export function specimen(kind: string, size: number[], seed: number, view: Pick<Settings, 'zoom' | 'detail' | 'penWidth'>, sink = false): string {
  const set = { ...REFERENCE_SETTINGS, ...view, bearing: 326, tilt: 42, marginalia: false, frame: false,
    imageHatching: 0, imageHighlight: 0, imagePreserveSpace: false, shadows: false, pour: false, silkscreen: false };
  const cam = new Camera(set);
  const parts: Part[] = [], pads: Pad[] = [];
  const part = addPart(parts, pads, { kind, size, sink }, 0, 0, 0, 1, 0.65);
  part.seed = seed;
  part.own = true;
  // Crop the depth buffer to this footprint, with the same physical pen and pixel size as a board.
  const top = part.h + (sink ? 16 : 0);
  const dx = (part.cx * Math.abs(cam.cb) + part.cy * Math.abs(cam.sb) + 1.3) * cam.s;
  const dy = (part.cx * Math.abs(cam.sb) + part.cy * Math.abs(cam.cb) + 1.3) * cam.s * cam.sa;
  const x = cam.cx - dx, y = cam.cy - dy - top * cam.ca * cam.s;
  cam.rect.splice(0, 4, x, y, cam.cx + dx, cam.cy + dy);
  const target = readImage(grey, set, [0, 0, 2, 2]);
  const board: Board = { parts, pads, plan, hw: 100, hh: 100, edge: false, r: 0, thickness: 1.6,
    outline: boardOutline(100, 100, 0), traces: [], vias: [], holes: [], fiducials: [], pour: [], silk: [], text: [] };
  const { pens } = render({ set, cam, target, board });
  const ink = pens.map((strokes, i) => '<path stroke="' + set.pens[i] + '" d="' + pathData(strokes) + '"/>').join('');
  return '<svg width="108" height="69" viewBox="' + [x, y, 2 * dx, cam.rect[3] - y].join(' ') +
    '" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="' + set.penWidth + '">' + ink + '</svg>';
}

function caption(kind: string, size: number[], sink = false): string {
  if (kind === 'chip') {
    const name = Object.entries(CHIPS).find(([, dims]) => dims[0] === size[0])?.[0];
    return name + ' ' + ['resistor', 'capacitor', 'ferrite bead', 'LED'][size[3]];
  }
  const gull = kind === 'gull' && Object.entries(GULLS).find(([, dims]) => dims.every((v, i) => v === size[i]));
  const name = gull ? gull[0] : [kind, size.join(' / ')].filter(Boolean).join('　');
  return sink ? name + ' with heat sink' : name;
}

/** Save contact sheets for every catalogue size and placement variant, including heat-sink assemblies. */
export function drawPackages(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const seeds: number[] = [];
  for (let seed = 1; seeds.filter(Boolean).length < 3; seed++) seeds[packageStyle(seed)] ??= seed;
  const cases = packageCases();
  const pages: string[] = [];
  for (let start = 0; start < cases.length; start += 5) {
    const group = cases.slice(start, start + 5);
    const w = 112 * views.length + 64, h = 35 + group.length * 238;
    const svg = ['<svg xmlns="http://www.w3.org/2000/svg" font-family="sans-serif" font-size="13" width="' + w + '" height="' + h + '">',
      '<rect width="100%" height="100%" fill="white"/>'];
    views.forEach((v, i) => svg.push('<text x="' + (116 + i * 112) + '" y="20" text-anchor="middle">' + v.label + '</text>'));
    group.forEach(({ kind, size, sink }, row) => {
      const y = 30 + row * 238;
      svg.push('<rect x="0" y="' + y + '" width="100%" height="21" fill="#e8eeed"/>',
        '<text x="8" y="' + (y + 15) + '">' + caption(kind, size, sink) + '</text>');
      seeds.forEach((seed, style) => {
        const top = y + 23 + style * 70;
        svg.push('<text x="8" y="' + (top + 38) + '">Seed ' + seed + '</text>');
        views.forEach((v, col) => svg.push('<g transform="translate(' + (64 + col * 112) + ' ' + top + ')">' +
          specimen(kind, size, seed, v, sink) + '</g>'));
      });
    });
    const file = 'packages-' + String(pages.length + 1).padStart(2, '0') + '.svg';
    writeFileSync(path.join(dir, file), svg.join('\n') + '</svg>');
    pages.push('<li><a href="' + file + '">' + group.map(c => caption(c.kind, c.size, c.sink)).join(', ') + '</a></li>');
  }
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Seeded component designs</title>' +
    '<h1>Seeded component designs</h1><p>Each row keeps its seed across the views. The middle columns use Detail 1 and a 0.35 mm pen. ' +
    'Half detail uses 1× and a 0.35 mm pen. Broad pen uses 1×, Detail 0.25 and 2 mm. Fine pen uses 8×, Detail 2 and 0.1 mm. Each footprint is enlarged to fit its cell.</p><ol>' +
    pages.join('\n') + '</ol>');
  console.log(cases.length + ' packages × ' + seeds.length + ' constructions × ' + views.length + ' views in ' + dir);
}
