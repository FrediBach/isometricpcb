/**
 * The lab's drawing: a picture made into a board and drawn as the worker does it, with its
 * likeness, counts, ink per feature and PNG views of the sheet and close-ups.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
export { polylineLength } from '@/plot';
import { partCounts } from '@/part-mix';
import { planDrawing } from '@/panels';
import type { Picture } from '@/picture';
import { render } from '@/render';
import { boardScene, type Scene } from '@/scene';
import { DEFAULT_SETTINGS, type Settings } from '@/settings';
import { topPaths } from '@/recipes';
import { remapTarget, TARGET_CELL, toneAt } from '@/image-read';
import { blur, coverage, inked, likeness, oklab } from '@/image-tone';
import { paint } from './png';
import { readSvg } from '@/art';
import { makeMotif, MOTIFS, MOTIF_VARIATIONS } from '@/art-library';
import { letter } from '@/lettering';
import { pointInRing } from '@/geo';
import type { Board } from '@/board';

/** Each illustrated note at 32 mm with a 0.35 mm pen, in the order the panel offers them. */
export function motifSheet(): Buffer {
  const ink: number[][] = [], labels: number[][] = [], rules: number[][] = [];
  const step = 44, left = 52, top = 28, width = left + step * MOTIF_VARIATIONS;
  labels.push(...letter('Board art', 8, 13, { h: 5 }), ...letter('Floating Input / 32 mm / 0.35 mm pen', 8, 21, { h: 2 }));
  for (let v = 0; v < MOTIF_VARIATIONS; v++) {
    const x = left + (v + 0.5) * step;
    labels.push(...letter('Variation ' + (v + 1), x, 21, { h: 2.2, align: 'center' }));
    MOTIFS.forEach(({ id, name }, row) => {
      const y = top + (row + 0.5) * step;
      if (!v) {
        rules.push([8, y - step / 2, width, y - step / 2]);
        labels.push(...letter(String(row + 1).padStart(2, '0'), 8, y - 2, { h: 2 }));
        ink.push(...letter(name, 8, y + 5, { h: 2.8 }));
      }
      for (const s of makeMotif(id, v).geometry.shapes)
        for (const p of s.paths) ink.push(p.map((a, i) => 32 * a + (i % 2 ? y : x)));
    });
  }
  return paint([rules, labels, ink], ['#c4d8d0', '#086f58', '#0d302b'], 0.35, 7, [0, 0, width + 8, top + MOTIFS.length * step]);
}

/** A picture from a PNG file. */
export function pictureFile(file: string, name: string): Picture {
  const { width: w, height: h, data } = PNG.sync.read(readFileSync(file));
  const id = createHash('sha256').update(`${w}x${h}:`).update(data).digest('hex').slice(0, 16);
  return { id, name, w, h, rgba: new Uint8ClampedArray(data) };
}

export type Result = { scene: Scene; tally: Map<string, number[][]>; svg: string; ms: number; stats: ReturnType<typeof planDrawing>['stats']; likeness: number; ssim: number; counts: Record<string, number>; ink: Record<string, number>; sheet: Buffer; closeups: Buffer[]; plan: Buffer; squint: Buffer };

/** Draw a picture with some settings changed from the defaults, and an SVG file laid on it as board art if one is named. */
export function pictureScene(pic: Picture, more: Partial<Settings>, circuits = false, artFile?: string, reportLinks = false): Scene {
  const set: Settings = { ...structuredClone(DEFAULT_SETTINGS), image: pic.id, imageName: pic.name, ...more, motif: { ...DEFAULT_SETTINGS.motif, ...more.motif } };
  if (!artFile) return boardScene(pic, set, undefined, circuits, undefined, reportLinks);
  const svg = readFileSync(artFile, 'utf8');
  const art = { id: createHash('sha256').update(svg).digest('hex').slice(0, 16), geometry: readSvg(svg) };
  return boardScene(pic, { ...set, art: art.id }, undefined, circuits, art, reportLinks);
}

/** Render one review view of a board already laid out. */
export function drawView(scene: Scene, closeups: [number, number, number][]): Result {
  const { set } = scene;
  const t0 = performance.now();
  const tally = new Map<string, number[][]>();
  const drawing = render(scene, undefined, tally);
  const planned = planDrawing(drawing.pens, set, scene.cam.layout);
  const ms = performance.now() - t0;
  const t = remapTarget(scene.target, set);
  const cov = coverage(drawing.pens, { x0: t.x0, y0: t.y0, cell: TARGET_CELL, W: t.W, H: t.H }, set.penWidth, set.mono);
  const like = likeness(cov, t, set, t.paper - t.dark).likeness;
  const ink: Record<string, number> = {};
  for (const [name, lines] of tally) {
    let mm = 0;
    for (const l of lines) for (let i = 2; i < l.length; i += 2) mm += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
    ink[name] = Math.round(mm);
  }
  const [W, H] = scene.cam.sheet;
  const colours = set.mono ? set.pens.map(() => '#000000') : set.pens;
  const sheet = paint(drawing.pens, colours, set.penWidth, 4, [0, 0, W, H]);
  const close = closeups.map(([cx, cy, size]) => paint(drawing.pens, colours, set.penWidth, 14, [cx - size / 2, cy - size / 3, cx + size / 2, cy + size / 3]));
  const sizes = partCounts(scene.board.parts);
  return { scene, tally, stats: planned.stats, svg: planned.svg, ms, likeness: like.score, ssim: like.ssim, counts: { ...drawing.counts, small: sizes[0], medium: sizes[1], large: sizes[2] }, ink, sheet, closeups: close, plan: planPng(scene), squint: squintPng({ ...scene, target: t }, cov) };
}

/** Zone colours for the plan view, bare to power. */
const ZONE_RGB = [[250, 250, 250], [214, 150, 100], [240, 210, 120], [160, 210, 140], [110, 160, 220], [150, 90, 200], [200, 60, 60]];

/**
 * The target's tone on the left and the board's plan over the sheet on the right, 2 px per mm;
 * each deck's plan at its height over what it covers.
 */
function planPng(scene: Scene): Buffer {
  const { cam, target: t } = scene;
  const [W0, H0] = cam.sheet;
  const ppm = 2, W = Math.round(W0 * ppm), H = Math.round(H0 * ppm);
  const png = new PNG({ width: W * 2, height: H });
  // Every board of the stack with its camera, the top deck first.
  const boards: { board: Board; cam: typeof cam }[] = [...(scene.board.decks ?? []).map((d) => ({ board: d.board, cam: cam.deck(d.x, d.y, d.z) })).reverse(), { board: scene.board, cam }];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = (x + 0.5) / ppm, sy = (y + 0.5) / ppm;
      const ci = Math.floor((sx - t.x0) / t.cell), cj = Math.floor((sy - t.y0) / t.cell);
      const tone = ci >= 0 && cj >= 0 && ci < t.W && cj < t.H ? t.tone[cj * t.W + ci] : 1;
      const g = Math.round(tone * 255);
      const a = (y * W * 2 + x) * 4;
      png.data.set([g, g, g, 255], a);
      let board = scene.board, bx = 0, by = 0;
      for (const L of boards) {
        [bx, by] = L.cam.ground(sx, sy);
        board = L.board;
        if (L.board === scene.board || pointInRing(bx, by, L.board.outline)) break;
      }
      const p = board.plan;
      const i = Math.floor((bx - p.x0) / p.cell), j = Math.floor((by - p.y0) / p.cell);
      const inside = Math.abs(bx) < board.hw && Math.abs(by) < board.hh && i >= 0 && j >= 0 && i < p.W && j < p.H;
      const c = inside ? ZONE_RGB[p.zone[j * p.W + i]] : [255, 255, 255];
      const f = inside ? 0.55 + 0.45 * p.fill[j * p.W + i] : 0;
      const b = (y * W * 2 + W + x) * 4;
      png.data.set([Math.round(255 - (255 - c[0]) * f), Math.round(255 - (255 - c[1]) * f), Math.round(255 - (255 - c[2]) * f), 255], b);
    }
  for(const g of scene.board.assemblies ?? []) for(const c of g.connections) for(const pts of topPaths(c)) {
    for(let i=2;i<pts.length;i+=2) {
      const ax=cam.sx(pts[i-2],pts[i-1])*ppm,ay=cam.sy(pts[i-2],pts[i-1],0)*ppm;
      const bx=cam.sx(pts[i],pts[i+1])*ppm,by=cam.sy(pts[i],pts[i+1],0)*ppm;
      const steps=Math.max(1,Math.ceil(Math.hypot(bx-ax,by-ay)));
      for(let j=0;j<=steps;j++) {
        const x=Math.floor(ax+(bx-ax)*j/steps),y=Math.floor(ay+(by-ay)*j/steps);
        if(x>=0 && x<W && y>=0 && y<H) png.data.set([30,37,40,255],(y*png.width+W+x)*4);
      }
    }
  }
  return PNG.sync.write(png);
}

/** The target's tone and the drawing's, both blurred as seen from across the room (σ 3 mm), side by side. */
function squintPng(scene: Scene, cov: Float32Array[]): Buffer {
  const t = scene.target;
  const rgb = inked(cov, scene.set);
  const drawn = new Float32Array(t.W * t.H), want = new Float32Array(t.W * t.H);
  const lab = [0, 0, 0];
  for (let i = 0; i < drawn.length; i++) {
    oklab(rgb[0][i], rgb[1][i], rgb[2][i], lab);
    drawn[i] = (lab[0] - t.dark) / (t.paper - t.dark);
    want[i] = t.weight[i] > 0 ? t.tone[i] : 1;
  }
  blur(drawn, t.W, t.H, 3 / t.cell);
  blur(want, t.W, t.H, 3 / t.cell);
  const png = new PNG({ width: t.W * 2, height: t.H });
  for (let y = 0; y < t.H; y++)
    for (let x = 0; x < t.W; x++) {
      const i = y * t.W + x;
      const a = Math.round(Math.max(0, Math.min(1, want[i])) * 255), b = Math.round(Math.max(0, Math.min(1, drawn[i])) * 255);
      png.data.set([a, a, a, 255], (y * t.W * 2 + x) * 4);
      png.data.set([b, b, b, 255], (y * t.W * 2 + t.W + x) * 4);
    }
  return PNG.sync.write(png);
}

/** A target region from `lab/images/regions.json`: a box in sheet mm, and a tone limit that keeps only ink over darker source. */
export type Region = { name: string; box: [number, number, number, number]; tone?: number };

/** Edge of the tiles that find hatch with no trace beside it, mm, aligned to the drawing area. */
const TILE = 5;
/** Longest step when sampling a stroke for the region figures, mm. */
const STEP = 0.25;

/** What a region holds: ink per feature, the tiles bearing hatch, trace and strip copper, and the bank pass's account of its cells. */
export type RegionFigures = {
  hatchMm: number; outlineMm: number; stripTraceMm: number; otherTraceMm: number;
  tiles: { hatch: number; hatchOnly: number; strip: number };
  /** Tiles as `i,j` on the grid of 5 mm tiles from the drawing area's corner. */
  hatchOnlyTiles: string[]; stripTiles: string[];
  /** Given a baseline run: how many of its hatch-only tiles strip copper now reaches. */
  reached?: { count: number; of: number };
  bankCells?: Record<string, number>; bankCandidates?: Record<string, number>;
};

/**
 * Measure each region in one drawing's tally: hatch and plane outline, strip copper and other
 * traces, sampled every 0.25 mm at most and kept where the box and tone limit allow. `baseline`
 * gives each region's hatch-only tiles from an earlier run.
 */
export function regionFigures(scene: Scene, tally: Map<string, number[][]>, regions: Region[], baseline?: Record<string, { hatchOnlyTiles: string[] }>): Record<string, RegionFigures> {
  const [rx, ry] = scene.cam.rect;
  const out: Record<string, RegionFigures> = {};
  for (const region of regions) {
    const [x0, y0, x1, y1] = region.box;
    const keeps = (x: number, y: number) =>
      x >= x0 && x <= x1 && y >= y0 && y <= y1 && (region.tone === undefined || (toneAt(scene.target, x, y) ?? 1) <= region.tone);
    const tiles = { hatch: new Set<string>(), trace: new Set<string>(), strip: new Set<string>() };
    const measure = (key: string, into?: Set<string>[]) => {
      let mm = 0;
      for (const l of tally.get(key) ?? [])
        for (let i = 2; i < l.length; i += 2) {
          const ax = l[i - 2], ay = l[i - 1], dx = l[i] - ax, dy = l[i + 1] - ay;
          const len = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(len / STEP));
          for (let j = 0; j < n; j++) {
            const x = ax + dx * (j + 0.5) / n, y = ay + dy * (j + 0.5) / n;
            if (!keeps(x, y)) continue;
            mm += len / n;
            const tile = `${Math.floor((x - rx) / TILE)},${Math.floor((y - ry) / TILE)}`;
            for (const set of into ?? []) set.add(tile);
          }
        }
      return mm;
    };
    const hatchMm = measure('pour', [tiles.hatch]);
    const outlineMm = measure('pour/edge');
    const otherTraceMm = measure('traces', [tiles.trace]);
    const stripTraceMm = measure('traces/strip', [tiles.trace, tiles.strip]);
    const hatchOnlyTiles = [...tiles.hatch].filter(t => !tiles.trace.has(t)).sort();
    const figures: RegionFigures = {
      hatchMm: Math.round(hatchMm * 10) / 10, outlineMm: Math.round(outlineMm * 10) / 10,
      stripTraceMm: Math.round(stripTraceMm * 10) / 10, otherTraceMm: Math.round(otherTraceMm * 10) / 10,
      tiles: { hatch: tiles.hatch.size, hatchOnly: hatchOnlyTiles.length, strip: tiles.strip.size },
      hatchOnlyTiles, stripTiles: [...tiles.strip].sort(),
    };
    const before = baseline?.[region.name]?.hatchOnlyTiles;
    if (before) figures.reached = { count: before.filter(t => tiles.strip.has(t)).length, of: before.length };
    const banks = scene.board.routingReport?.banks;
    if (banks) {
      const inBox = ({ x, y }: { x: number; y: number }) => {
        const sx = scene.cam.sx(x, y), sy = scene.cam.sy(x, y, 0);
        return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1;
      };
      figures.bankCells = countBy(banks.cells.filter(inBox).map(c => c.stop));
      figures.bankCandidates = countBy(banks.candidates.filter(inBox).map(c => c.outcome));
    }
    out[region.name] = figures;
  }
  return out;
}

/** How many times each value occurs. */
export function countBy(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}
