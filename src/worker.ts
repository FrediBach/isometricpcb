/// <reference lib="webworker" />
import { layout, planDrawing } from './panels';
import { renderViews } from './views';
import { polylineLength, type PlotStats } from './plot';
import { boardProjection, type Affine } from './image-map';
import type { TitleBlock } from './silk';
import { render, type Counts } from './render';
import type { Settings } from './settings';
import type { StageProgress } from './app/stages';
import type { Picture } from './picture';
import { remapTarget, TARGET_CELL, type Target } from './image-read';
import { coverage, likeness, type Likeness } from './image-tone';
import { topPaths } from './recipes';
import { partCounts } from './part-mix';
import { boardScene } from './scene';
import { ZONES, type Board, type Plan, type Zone } from './board';
import type { Camera } from './camera';
import type { PinOutcomes } from './image-pins';
import { readSvg, type ArtSource } from './art';

/** Strokes and ink (mm) per tally name (`traces`, `tops`) in a drawing. */
export type Features = Record<string, [strokes: number, ink: number]>;
/** The board's plan for the preview's Plan view: its grid of zones and where it lies on the sheet. */
/** One board's plan on the sheet: its cells' zones, row by row from its near edge, and where its plan's corners fall, far left first. */
export type BoardPlan = { W: number; H: number; zone: Uint8Array; corners: [number, number][] };
/** The plan view: the main board's plan, each deck's at its height clipped to its outline (sheet mm, as SVG path data), and the main board's measures. */
export type PlanView = BoardPlan & { decks?: (BoardPlan & { outline: string })[]; shares: Record<Zone, number>; sizes: [number, number, number]; traceMm: number; longestTraceMm: number; circuits?: { groups: number; connections: number; changes: number; paths: string } };

/**
 * Draw a sheet (with the picture if the worker hasn't been sent it yet), or score the last
 * drawing again with new pens.
 */
export type Job =
  | { kind: 'draw'; id: number; set: Settings; picture?: Picture; circuits?: boolean; /** The SVG `set.art` names, if the worker hasn't been sent it. */ art?: { id: string; svg: string } }
  | { kind: 'score'; id: number; set: Settings };
export type Reply =
  | { id: number; kind: 'scored'; likeness: Likeness | null }
  | ({ id: number; kind: 'progress' } & StageProgress)
  | { id: number; kind: 'done'; svg: string; stats: PlotStats; projection: Affine; title?: TitleBlock; titleVisible: boolean; motif?: Settings['motif']; counts: Counts; features: Features; ms: number; likeness?: Likeness; size: [number, number]; plan: PlanView; pins?: PinOutcomes; stack?: Board['stack']; tinted?: Blob }
  | { id: number; kind: 'error'; text: string; missing?: string };

/** Pictures sent, the last two used, by id. */
const pictures = new Map<string, Picture>();
const PICTURES = 2;
/** Artworks sent, read, the last two used, by id. */
const artworks = new Map<string, ArtSource>();

/** The artwork a drawing asks for, read from its SVG when it is sent; undefined if the worker hasn't got it. */
function artwork(id: string, sent?: { id: string; svg: string }): ArtSource | undefined {
  if (!id) return undefined;
  const art = sent?.id === id ? { id, geometry: readSvg(sent.svg) } : artworks.get(id);
  if (!art) return undefined;
  artworks.delete(id);
  artworks.set(id, art);
  while (artworks.size > PICTURES) artworks.delete(artworks.keys().next().value!);
  return art;
}

/** The last drawing's pen coverage and target, to score it again when the pens change. */
let scored: { cov: Float32Array[]; target: Target } | null = null;

/** A picture by id, kept as the most recently used. */
function picture(id: string, sent?: Picture): Picture | undefined {
  const pic = sent ?? pictures.get(id);
  if (!pic) return undefined;
  pictures.delete(pic.id);
  pictures.set(pic.id, pic);
  while (pictures.size > PICTURES) pictures.delete(pictures.keys().next().value!);
  return pic;
}

/** How like its image the last drawing is, through the pens and paper of `set`. */
function score(set: Settings): Likeness | null {
  if (!scored) return null;
  const t = remapTarget(scored.target, set);
  return likeness(scored.cov, t, set, t.paper - t.dark).likeness;
}

function features(t: Map<string, number[][]>): Features {
  const out: Features = {};
  for (const [name, lines] of t) {
    let ink = 0;
    for (const l of lines) for (let i = 2; i < l.length; i += 2) ink += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
    out[name] = [lines.length, ink];
  }
  return out;
}

/** The picture with its masks' tints as a PNG, for the image well and overlay; one kept per tinted picture. */
const tintedPngs = new WeakMap<Picture, Blob>();
async function png(p: Picture): Promise<Blob> {
  const canvas = new OffscreenCanvas(p.w, p.h);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.rgba), p.w, p.h), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

const post = (r: Reply, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(r, transfer);

/** Progress for one job: every milestone, but counted progress within a step at most every 50 ms. */
function reporter(id: number) {
  let last: StageProgress['stage'] | null = null;
  let at = 0;
  return (p: StageProgress) => {
    const now = performance.now();
    if (p.done !== undefined && p.stage === last && now - at < 50) return;
    last = p.stage;
    at = now;
    post({ id, kind: 'progress', ...p });
  };
}

self.onmessage = async (e: MessageEvent<Job>) => {
  const job = e.data;
  if (job.kind === 'score') {
    post({ id: job.id, kind: 'scored', likeness: score(job.set) });
    return;
  }
  const { id, set } = job;
  const report = reporter(id);
  try {
    const pic = picture(set.image, job.picture);
    if (!pic) {
      post({ id, kind: 'error', text: 'Choose the image again.', missing: set.image });
      return;
    }
    const t0 = performance.now();
    report({ stage: 'layout' });
    const scene = boardScene(pic, set, (note) => report({ stage: 'layout', note }), job.circuits, artwork(set.art, job.art));
    const filed = new Map<string, number[][]>();
    // Views draw the board once a sheet; `drawing` is then the 1× one, scored and giving the title's place.
    const sheets = layout(set);
    const views = sheets.mode === 'views' ? renderViews(scene, sheets, report, filed) : null;
    const drawing = views?.base ?? render(scene, report, filed);
    report({ stage: 'plan', note: 'Joining strokes, ordering pens' });
    const planned = planDrawing(views?.pens ?? drawing.pens, set, views ? sheets : scene.cam.layout);
    const t = scene.target;
    scored = { cov: coverage(drawing.pens, { x0: t.x0, y0: t.y0, cell: TARGET_CELL, W: t.W, H: t.H }, set.penWidth, set.mono), target: t };
    const { board, cam } = scene;
    const p = board.plan;
    const shares = Object.fromEntries(ZONES.map((z) => [z, 0])) as Record<Zone, number>;
    for (let k = 0; k < p.zone.length; k++) shares[ZONES[p.zone[k]]] += 1 / p.zone.length;
    const main = boardPlan(p, cam);
    // Each deck's plan at its height, through its own camera, clipped to its outline.
    const decks = board.decks?.map((d) => {
      const c = cam.deck(d.x, d.y, d.z), r = d.board.outline;
      let outline = '';
      for (let i = 0; i < r.length; i += 2) outline += (i ? 'L' : 'M') + c.sx(r[i], r[i + 1]).toFixed(2) + ' ' + c.sy(r[i], r[i + 1], 0).toFixed(2);
      return { ...boardPlan(d.board.plan, c), outline: outline + 'Z' };
    });
    const groups = board.assemblies ?? [];
    const paths = groups
      .flatMap((g) =>
        g.connections.flatMap((c) =>
          topPaths(c).map((pts) => {
            const commands = [];
            for (let i = 0; i < pts.length; i += 2)
              commands.push((i ? 'L' : 'M') + cam.sx(pts[i], pts[i + 1]).toFixed(2) + ' ' + cam.sy(pts[i], pts[i + 1], 0).toFixed(2));
            return commands.join(' ');
          })
        )
      )
      .join(' ');
    const circuits = job.circuits
      ? {
          paths,
          groups: groups.length,
          connections: groups.reduce((n, g) => n + g.connections.length, 0),
          changes: groups.reduce((n, g) => n + g.connections.filter((c) => c.bridge).length, 0),
        }
      : undefined;

    let tinted: Blob | undefined;
    if (scene.tinted) {
      tinted = tintedPngs.get(scene.tinted) ?? (await png(scene.tinted));
      tintedPngs.set(scene.tinted, tinted);
    }
    const ink = features(filed);
    const longestTraceMm = board.traces.reduce((max, trace) => Math.max(max, polylineLength(trace.pts)), 0);
    post({ id, kind: 'done', projection: boardProjection(cam), title: drawing.title, titleVisible: drawing.titleVisible, motif: board.art?.motif?.settings, svg: planned.svg, stats: planned.stats, counts: drawing.counts, features: ink, ms: performance.now() - t0, likeness: score(set) ?? undefined, size: [board.hw * 2, board.hh * 2], plan: { ...main, ...(decks?.length ? { decks } : {}), shares, sizes: partCounts(board.parts), traceMm: ink.traces?.[1] ?? 0, longestTraceMm, circuits }, pins: board.pins, stack: board.stack, tinted }, [main.zone.buffer, ...(decks ?? []).map((d) => d.zone.buffer)]);
  } catch (err) {
    post({ id, kind: 'error', text: err instanceof Error ? err.message : String(err) });
  }
};

/** A board's plan as the plan view draws it, through the board's camera: a copy of its zones, and its corners on the sheet. */
function boardPlan(p: Plan, cam: Camera): BoardPlan {
  const [x0, y0, x1, y1] = [p.x0, p.y0, p.x0 + p.W * p.cell, p.y0 + p.H * p.cell];
  const corners = [[x0, y1], [x1, y1], [x1, y0], [x0, y0]].map(([x, y]): [number, number] => [cam.sx(x, y), cam.sy(x, y, 0)]);
  return { W: p.W, H: p.H, zone: p.zone.slice(), corners };
}
