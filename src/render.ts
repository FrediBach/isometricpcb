/**
 * One drawing of a board, in pass order: masks first, then every face into the depth buffer,
 * then shadows, then the lines, from the board's surface (pour, copper, silkscreen) up to the
 * parts standing on it. See docs/render-pipeline.md.
 */
import { boardOutline, type Board, type Text, type Trace } from './board';
import type { StageProgress } from './app/stages';
import { ImageHatching } from './image-hatching';
import { ImageSpace } from './image-space';
import { humanize } from './humanize';
import { boardTitle, SILK_EDGE, titleFits, type TitleBlock } from './silk';
import { letter } from './lettering';
import { LOD, shows } from './lod';
import { frame, marginalia } from './marginalia';
import { packageStyle } from './package-style';
import { model, screwHead, standoff } from './models';
import { panelOrigin, trimToPanels } from './panels';
import { Paper, type Test } from './raster';
import { ringArea, pointInRing, strokeRings } from './geo';
import { COPPER, LINEWORK, POUR_UNLIMITED, SHADOWS, SILK, layerPen, sunBearing, type LayerId } from './settings';
import type { Scene } from './scene';
import { circle, newSolid, prism, segments, type Build, type Solid } from './solid';
import { PART_KEYS } from './image-masks';
import { BAND_DENSITY, bandAt, pourAngles, pourClearance, pourPlanes, traceOutlines } from './pour';
import type { ArtPrint, BoardArt } from './art';
import type { Camera } from './camera';
import type { MaskField } from './image-masks';
import { hash } from './rng';
import { levels, POST_SALT, type Deck, type Level } from './stack';

export type Counts = { parts: number; pads: number; traces: number; vias: number };
export type Drawing = { pens: number[][][]; counts: Counts; title?: TitleBlock; titleVisible: boolean };

/** Depth-buffer pixels for one sheet, and the most a set of sheets gets (each takes about 30 bytes). */
const PAPER_PIXELS = 7e6;
const PAPER_PIXELS_MAX = 2.4e7;
/** Copper's clearance from the pour round it, mm. */
const CLEARANCE = 0.35;
/** Spacing of the pour's hatching, and of the shadows', mm on paper. */
const POUR_MM = 1.05;
const SHADOW_MM = 0.95;
/** Spacing of the hatching that fills board art, as solid copper or ink, mm on paper. */
const ART_MM = 0.5;

/** Reports where the drawing has got to; called often, so keep it cheap. */
export type OnStage = (p: StageProgress) => void;

type Masks = { board: Uint8Array; inner: Uint8Array; copper: Uint8Array; clear: Uint8Array; shadow: Uint8Array; foot: Uint8Array };

/** A board of the stack as one drawing sees it: its camera, settings and masks, and its copper as rings. */
type Drawn = Level & {
  B: Build;
  /** The settings masks vary over this board, in its frame. */
  local?: MaskField;
  holeRings: number[][];
  padRings: number[][];
  viaRings: number[][];
  traceRings: number[][][];
  drops: { ring: number[]; width: number }[];
  /** Its copper mask, kept for its holes' rings, drawn last. */
  copper: Uint8Array;
  art?: ArtMask[];
};

/** `tally`, when given, collects every stroke by the feature that drew it (see `Paper.tally`). */
export function render(scene: Scene, onStage: OnStage = () => {}, tally: Map<string, number[][]> | null = null): Drawing {
  const { set, cam, target, board } = scene;
  const sheetMasks = scene.masks?.sheet;
  const paper = cam.panels.length === 1 ? new Paper(cam) : new Paper(cam, Math.min(PAPER_PIXELS * cam.panels.length, PAPER_PIXELS_MAX));
  paper.tally = tally;
  const hatchField = sheetMasks?.field('imageHatching');
  const hatching = hatchField || set.imageHatching > 0 ? new ImageHatching(target, hatchField ?? set.imageHatching, cam.nib) : undefined;
  const A = (sunBearing(set) * Math.PI) / 180;
  const B: Build = { cam, set, sun: [Math.sin(A), Math.cos(A)], hatching };
  const M: Masks = { board: paper.mask(), inner: paper.mask(), copper: paper.mask(), clear: paper.mask(), shadow: paper.mask(), foot: paper.mask() };
  const counts: Counts = { parts: 0, pads: 0, traces: 0, vias: 0 };
  /** Draw with strokes filed under a layer, and its pen if it has its own. */
  const withPen = (layer: LayerId, draw: () => void): void => {
    paper.penOverride = set.customLayerPens ? set.layerPens[layer] : undefined;
    paper.layer = layer;
    try { draw(); } finally { paper.penOverride = undefined; paper.layer = ''; }
  };
  const wide = (w: number) => shows(cam, LOD.trace, w);

  // Every board of the stack, lowest first, each with its camera and its copper as rings.
  onStage({ stage: 'board' });
  const stack: Drawn[] = levels(board, cam, set).map((L, li) => {
    const LB: Build = li === 0 ? B : { ...B, cam: L.cam, set: L.set };
    const b = L.board;
    const padRings = b.pads.map(p => {
      if (!p.round) return box(p.x, p.y, p.hx, p.hy);
      const r = Math.max(p.hx, p.hy);
      const part = b.parts[p.part];
      if (part.kind === 'tp' && shows(cam, LOD.pad, Math.SQRT2 * r * cam.sa)) {
        // Exposed probe lands come round, square or diamond-shaped inside the reserved copper.
        const style = packageStyle(part.seed);
        if (style === 1) return box(p.x, p.y, r * Math.SQRT1_2, r * Math.SQRT1_2);
        if (style === 2) return circle(p.x, p.y, r, 4);
      }
      return circle(p.x, p.y, r, segments(LB, r));
    });
    return {
      ...L,
      B: LB,
      local: li === 0 ? scene.masks?.board : L.deck?.field,
      holeRings: b.holes.map((h) => circle(h.x, h.y, h.r, segments(LB, h.r))),
      padRings,
      viaRings: b.vias.map((v) => circle(v.x, v.y, v.d / 2, Math.max(8, segments(LB, v.d / 2)))),
      traceRings: b.traces.map((t) => strokeRings(t.pts, t.width / 2)),
      // Teardrops show only where their trace is drawn as two edges.
      drops: L.set.teardrops ? teardrops(b).filter((d) => wide(d.width)) : [],
      copper: li === 0 ? M.copper : paper.mask(),
    };
  });
  const cams = stack.map((D) => D.cam);

  /** Fill a board's masks: the board (less its holes), its copper, the clearance round the copper and its art. */
  const fillMasks = (D: Drawn) => {
    const b = D.board;
    paper.fillMask(M.board, [b.outline]);
    // Silkscreen keeps a little in from the edge, as fabs require.
    paper.fillMask(M.inner, [b.inner ?? boardOutline(b.hw - SILK_EDGE, b.hh - SILK_EDGE, Math.max(0.01, b.r - SILK_EDGE))]);
    for (const r of D.holeRings) paper.fillMask(M.board, [r], 0);
    for (const r of D.padRings) paper.fillMask(D.copper, [r]);
    for (const r of D.viaRings) paper.fillMask(D.copper, [r]);
    b.traces.forEach((t, i) => { if (wide(t.width)) for (const r of D.traceRings[i]) paper.fillMask(D.copper, [r]); });
    for (const d of D.drops) paper.fillMask(D.copper, [d.ring]);
    for (const h of b.holes) paper.fillMask(D.copper, [circle(h.x, h.y, h.ring, segments(D.B, h.ring))]);
    for (const r of D.padRings) paper.fillMask(M.clear, [grow(r, CLEARANCE)]);
    for (const v of b.vias) paper.fillMask(M.clear, [circle(v.x, v.y, v.d / 2 + CLEARANCE, 10)]);
    for (const h of b.holes) paper.fillMask(M.clear, [circle(h.x, h.y, h.ring + CLEARANCE, segments(D.B, h.ring))]);
    for (const t of b.traces) for (const r of strokeRings(t.pts, t.width / 2 + CLEARANCE)) paper.fillMask(M.clear, [r]);
    for (const d of D.drops) for (const r of [d.ring, ...strokeRings([...d.ring, d.ring[0], d.ring[1]], CLEARANCE)]) paper.fillMask(M.clear, [r]);
    for (const [x, y] of b.fiducials) paper.fillMask(M.clear, [circle(x, y, 1.5, 16)]);
    // Board art: its own mask, painted in order so light shapes cut dark ones away; clear of the pour.
    if (b.art) {
      D.art = [artMask(paper, b.art, wide)];
      if (b.art.motif?.svg) D.art.push(artMask(paper, b.art.motif.svg, wide));
      for (const r of artClearance(b.art)) paper.fillMask(M.clear, [r]);
    }
  };

  // Solids: each board's edge and the parts that can show in the drawing area, each remembering its board.
  onStage({ stage: 'parts' });
  const solids: Solid[] = [];
  const owner: number[] = [];
  const total = stack.reduce((n, D) => n + D.board.parts.length, 0);
  let done = 0;
  const [rx0, ry0, rx1, ry1] = cam.rect;
  stack.forEach((D, li) => paper.use(D.cam, () => {
    const b = D.board, c = D.cam, local = D.local;
    const add = (s: Solid) => {
      solids.push(s);
      owner.push(li);
    };
    if (b.edge) {
      const slab = newSolid('board');
      prism(D.B, b.outline, -b.thickness, 0, { pen: LINEWORK, top: true, cast: false, layer: 'board' }, slab);
      // The main board's top face is the surface everything else is drawn on; only its edge hides
      // things. A deck's top face hides what stands under and behind it.
      if (li === 0) slab.faces = slab.faces.filter((f) => f[0].some((v, i) => i % 3 === 2 && v < -0.01));
      add(slab);
    }
    // What joins each deck standing on this board to it: its standoffs, and the shadow it casts.
    for (const up of stack) if (up.deck && up.deck.on + 1 === li) add(underDeck(D.B, up.deck, D.cam));
    // A screw head on this deck over each of its posts.
    if (D.deck?.posts.length) add(screws(D.B, D.deck));
    b.parts.forEach((p) => {
      onStage({ stage: 'parts', done: done++, total });
      // Each part is drawn with the settings where it stands; a deck's link with its board's own, so it meets the deck.
      const own = local && p.kind !== 'link' ? local.settingsAt(p.x, p.y, PART_KEYS) : D.set;
      const H = p.h * own.heightScale + 25;
      const sx0 = Math.min(c.sx(p.x - p.cx, p.y - p.cy), c.sx(p.x + p.cx, p.y - p.cy), c.sx(p.x - p.cx, p.y + p.cy), c.sx(p.x + p.cx, p.y + p.cy));
      const sx1 = Math.max(c.sx(p.x - p.cx, p.y - p.cy), c.sx(p.x + p.cx, p.y - p.cy), c.sx(p.x - p.cx, p.y + p.cy), c.sx(p.x + p.cx, p.y + p.cy));
      const sy = c.sy(p.x, p.y, 0);
      const reach = (Math.max(p.cx, p.cy) * c.s) * 1.5;
      if (sx1 < rx0 || sx0 > rx1 || sy + reach < ry0 || sy - reach - H * c.ca * c.s > ry1) return;
      if (!shows(c, LOD.part, Math.max(p.cx, p.cy) * 2)) return;
      paper.fillMask(M.foot, [box(p.x, p.y, p.cx, p.cy)]);
      add(model(own === D.set ? D.B : { ...D.B, set: own }, p));
      counts.parts++;
    });
    counts.pads += b.pads.length;
    counts.traces += b.traces.length;
    counts.vias += b.vias.length;
  }));

  // Depth
  onStage({ stage: 'light' });
  const faceNo = new Map<number[][], number>();
  solids.forEach((s, i) => paper.use(cams[owner[i]], () => {
    for (const f of s.faces) {
      const n = faceNo.size;
      faceNo.set(f, n);
      paper.fillFace(f, -1, n);
    }
  }));
  paper.finishDepth();

  const cutoffs = sheetMasks?.field('imageHighlight');
  const space = cutoffs || set.imagePreserveSpace ? new ImageSpace(target, cutoffs ?? set.imageHighlight, set.penWidth) : undefined;
  // Whether the board letters its own name, so the margin notes needn't repeat it.
  let titled = false;
  let title: TitleBlock | undefined;

  // Each board's surface, lowest first, with its own camera and masks.
  onStage({ stage: 'lines', note: 'Copper and silkscreen' });
  stack.forEach((D, li) => paper.use(D.cam, () => {
    if (li > 0) for (const m of [M.board, M.inner, M.clear, M.shadow]) m.fill(0);
    fillMasks(D);
    const { board, cam, B, local } = D;
    const set = D.set;
    const plan = board.plan;
    const silkMask = local?.varies('silkscreen') ? local : undefined;
    const pourMask = local?.varies('pour') ? local : undefined;
    /** Whether a switch is on at a board position, as the masks have it there. */
    const silkAt = (x: number, y: number) => silkMask?.on('silkscreen', x, y) ?? set.silkscreen;
    const anywhere = (key: 'pour' | 'silkscreen') => (local?.varies(key) ? local.peak(key) >= 0.5 : set[key]);
    const art = D.art;
    const { padRings, viaRings, traceRings, drops } = D;

    // Shadows on the board
    if (set.shadows) {
      const len = 1 / Math.tan((Math.max(5, set.sunHeight) * Math.PI) / 180);
      const ox = -B.sun[0] * len, oy = -B.sun[1] * len;
      solids.forEach((s, i) => {
        if (owner[i] !== li) return;
        for (const c of s.casts) {
          const r = c.ring;
          const dx = ox * c.h, dy = oy * c.h;
          const moved = r.map((v, i) => v + (i % 2 ? dy : dx));
          paper.fillMask(M.shadow, [r]);
          paper.fillMask(M.shadow, [moved]);
          const n = r.length / 2;
          const sgn = ringArea(r) >= 0 ? 1 : -1;
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            if (((r[j * 2 + 1] - r[i * 2 + 1]) * dx - (r[j * 2] - r[i * 2]) * dy) * sgn <= 0) continue;
            paper.fillMask(M.shadow, [[r[i * 2], r[i * 2 + 1], r[j * 2], r[j * 2 + 1], moved[j * 2], moved[j * 2 + 1], moved[i * 2], moved[i * 2 + 1]]]);
          }
        }
        for (const f of s.shade ?? []) paper.fillMask(M.shadow, f.map((r) => {
          const out: number[] = [];
          for (let i = 0; i < r.length; i += 3) out.push(r[i] + ox * r[i + 2], r[i + 1] + oy * r[i + 2]);
          return out;
        }));
      });
    }

    // Lines on the board's surface
    const onBoard = (x: number, y: number) => paper.on(M.board, x, y);
    if (board.art?.motif) paper.fillMask(M.shadow, [board.art.motif.frame], 0);
    if (set.shadows) withPen('shadows', () => castShadows(paper, M, hatching));
    if (anywhere('pour')) withPen('pour', () => {
      // The pour's own keep-out: the copper's clearance with round corners, opened out where it would close up on paper.
      const keep = pourKeepOut(B, board, padRings, drops, pourClearance(cam, CLEARANCE));
      const spacing = cam.gap(POUR_MM);
      const on = pourMask ? (x: number, y: number) => pourMask.on('pour', x, y) : undefined;
      // Cuts halve a plane, so the largest leaves room for two of the smallest.
      const style = { form: set.pourForm, round: set.pourRound, least: set.pourLeast, most: set.pourMost >= POUR_UNLIMITED ? Infinity : Math.max(set.pourMost, 2 * set.pourLeast) };
      const planes = pourPlanes(paper, plan, M.inner, keep, spacing, pourClearance(cam, CLEARANCE), style, target, on);
      const band = (x: number, y: number) => bandAt(planes, x, y);
      const [along, across] = pourAngles(cam);
      // Even hatching across each plane, none under shadows; the darkest band crossed.
      paper.hatchGround(COPPER, along, spacing, (x, y) => band(x, y) > 0 && !paper.on(M.shadow, x, y), { at: (x, y) => BAND_DENSITY[band(x, y)], minGap: Infinity });
      paper.hatchGround(COPPER, across, spacing, (x, y) => band(x, y) === 3 && !paper.on(M.shadow, x, y));
      paper.facet('edge', () => {
        for (const l of traceOutlines(planes, planes.level)) paper.ground2(COPPER, l, paper.seen);
      });
    });
    withPen('traces', () => {
      const draw = (t: Trace, i: number) => {
        if (wide(t.width)) outline(paper, COPPER, traceRings[i], D.copper, onBoard);
        else {
          const test: Test = (x, y, d) => !paper.on(D.copper, x, y) && onBoard(x, y) && paper.seen(x, y, d);
          paper.line3(COPPER, flat(t.pts), test);
        }
      };
      // Copper along image strips is filed apart for the draw lab; the strokes are the same.
      board.traces.forEach((t, i) => (t.strip ? paper.facet('strip', () => draw(t, i)) : draw(t, i)));
      outline(paper, COPPER, drops.map((d) => d.ring), D.copper, onBoard);
    });
    withPen('pads', () => {
      outline(paper, COPPER, padRings, D.copper, onBoard);
      outline(paper, COPPER, viaRings, D.copper, onBoard);
      board.vias.forEach((v) => {
        if (shows(cam, LOD.viaHole, v.drill)) paper.line3(COPPER, flat(circle(v.x, v.y, v.drill / 2, 10)), paper.seen, true);
      });
      for (const [x, y] of board.fiducials) {
        if (!shows(cam, LOD.fiducial, 1)) continue;
        paper.line3(COPPER, flat(circle(x, y, 0.5, 12)), paper.seen, true);
        paper.line3(COPPER, flat(circle(x, y, 1.5, 24)), paper.seen, true);
      }
    });
    if (art) withPen('artwork', () => {
      for (const mask of art) drawArt(paper, mask, onBoard, M.inner);
    });
    if (anywhere('silkscreen')) withPen('silkscreen', () => {
      const test: Test = (x, y, d) => !paper.on(M.clear, x, y) && paper.on(M.inner, x, y) && paper.seen(x, y, d);
      for (const l of board.silk) {
        if (!silkAt(l[0], l[1])) continue;
        const big = Math.max(...l.filter((_, i) => i % 2 === 0)) - Math.min(...l.filter((_, i) => i % 2 === 0)) + Math.max(...l.filter((_, i) => i % 2 === 1)) - Math.min(...l.filter((_, i) => i % 2 === 1));
        if (!shows(cam, LOD.outline, big / 2)) continue;
        paper.line3(SILK, flat(l), test);
      }
    });
    if (anywhere('silkscreen')) withPen('designators', () => {
      const test: Test = (x, y, d) => !paper.on(D.copper, x, y) && !art?.some((a) => paper.on(a.mask, x, y)) && paper.on(M.inner, x, y) && paper.seen(x, y, d);
      // A deck's top face is in the depth buffer: lettering on it must not count it as standing in front.
      const slack = li === 0 ? 0 : 1e-3;
      const clear = (l: number, t: number, r: number, b: number) => {
        if (space && !space.keepsBox(l, t, r, b)) return false;
        if (silkMask && !silkMask.on('silkscreen', ...cam.ground((l + r) / 2, (t + b) / 2))) return false;
        // Every pixel under this patch must be clear of copper and visible past the parts in front.
        const first = paper.index(l, t), last = paper.index(r, b);
        const width = last % paper.W - first % paper.W;
        for (let row = first; row <= last; row += paper.W) {
          const sy = paper.y0 + (Math.floor(row / paper.W) + 0.5) / paper.ppm;
          const depth = cam.groundDepth(sy) - slack;
          for (let p = row; p <= row + width; p++)
            if (M.clear[p] || paper.z[p] < depth) return false;
        }
        return true;
      };
      let letters = board.text;
      // The board's name and revision are the main board's.
      if (li === 0) {
        const manual = set.titleMode === 'manual' ? {
          cx: (2 * set.titleX - 1) * board.hw, cy: (1 - 2 * set.titleY) * board.hh, h: set.titleHeight,
        } : undefined;
        if (board.titleArea && set.titleMode !== 'hidden') title = boardTitle(board.titleArea, cam, clear, manual) ?? undefined;
        if (title && (!manual || (title.lines.every(t => silkAt(t.x, t.y)) && titleFits(title, board, cam, clear))))
          letters = [...letters, ...title.lines];
      } else if (board.titleArea && set.titleMode !== 'hidden') {
        // A deck letters its own name where it fits; it is not the drawing's title.
        const own = boardTitle(board.titleArea, cam, clear);
        if (own) letters = [...letters, ...own.lines.map(({ title: _title, ...t }) => t)];
      }
      paper.fine(() => {
        for (const t of letters) {
          if (!silkAt(t.x, t.y)) continue;
          if (!shows(cam, LOD.designator, t.h)) continue;
          if (t.title) titled = true;
          for (const l of lettered(B, t)) paper.line3(SILK, l, test);
        }
      });
    });
  }));

  // Parts
  onStage({ stage: 'lines', note: 'Parts' });
  // The boards' own edges and holes come after the trimming below, so they stand whole.
  const drawSolid = (s: Solid) => {
    for (const l of s.lines) {
      const layer = l.layer ?? s.layer ?? 'parts';
      paper.layer = layer;
      const on = l.on && faceNo.get(l.on);
      paper.line3(layerPen(set, layer, l.pen), l.pts, on === undefined ? paper.seen : paper.onFace(on), l.closed);
    }
    for (const l of s.flats) {
      const layer = l.layer ?? s.layer ?? 'parts';
      paper.layer = layer;
      const on = l.on && faceNo.get(l.on);
      paper.sheet(layerPen(set, layer, l.pen), l.pts, on === undefined ? paper.seen : paper.onFace(on));
    }
  };
  solids.forEach((s, i) => { if (s.layer !== 'board') paper.use(cams[owner[i]], () => drawSolid(s)); });
  paper.layer = '';

  space?.trim(paper.pens, tally);
  solids.forEach((s, i) => { if (s.layer === 'board') paper.use(cams[owner[i]], () => drawSolid(s)); });
  for (const D of stack) if (D.board.edge) paper.use(D.cam, () => withPen('board', () => {
    const { cam, B, board, holeRings } = D;
    board.holes.forEach((h, i) => {
      outline(paper, COPPER, [circle(h.x, h.y, h.ring, segments(B, h.ring))], D.copper);
      paper.line3(LINEWORK, flat(holeRings[i]), paper.seen, true);
      // Through the hole, the far side of its wall down to the board's underside.
      const top = holeRings[i].map((v, k) => (k % 2 ? cam.sy(holeRings[i][k - 1], v, 0) : cam.sx(v, holeRings[i][k + 1])));
      const inside: Test = (x, y, d) => pointInRing(x, y, top) && paper.seen(x, y, d - 5);
      const under: number[] = [];
      for (let k = 0; k < holeRings[i].length; k += 2) under.push(holeRings[i][k], holeRings[i][k + 1], -board.thickness);
      paper.line3(LINEWORK, under, inside, true);
    });
  }));

  const local = scene.masks?.board;
  const loose = local?.varies('humanize') ? local : undefined;
  if (set.humanize > 0 || loose) {
    for (const pen of paper.pens) for (const line of pen) {
      const a = cam.ground(line[0], line[1]);
      const b = cam.ground(line[line.length - 2], line[line.length - 1]);
      // Masks loosen or tighten each stroke by where its middle lies on the board.
      const amount = loose ? loose.at('humanize', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2) : set.humanize;
      if (amount > 0) humanize(line, amount, [Math.round(a[0] * 10), Math.round(a[1] * 10), Math.round(b[0] * 10), Math.round(b[1] * 10)], set.seed, cam.rect);
    }
  }
  const size: [number, number] = [board.hw * 2, board.hh * 2];
  const marginPen = paper.pens[layerPen(set, 'margin', LINEWORK)];
  if (cam.panels.length === 1) {
    if (set.frame) marginPen.push(...frame([rx0, ry0, rx1, ry1], cam.margins[0]));
    if (set.marginalia) marginPen.push(...marginalia(set, cam, size, titled));
  } else {
    trimToPanels(paper.pens, tally, cam.panels);
    const { cols, rows } = cam.layout;
    cam.panels.forEach(([x0, y0, x1, y1], i) => {
      if (set.frame) marginPen.push(...frame([x0, y0, x1, y1], cam.margins[0]));
      if (!set.marginalia) return;
      const col = i % cols;
      const notes = i < (rows - 1) * cols ? 'none' : cols === 1 ? 'all' : col === 0 ? 'title' : col === cols - 1 ? 'scale' : 'none';
      marginPen.push(...marginalia(set, cam, size, titled, undefined, { rect: [x0, y0, x1, y1], m: cam.margins[0], bottom: panelOrigin(cam.layout, i)[1] + cam.layout.sheet[1], notes }));
    });
  }
  return { pens: paper.pens, counts, title, titleVisible: titled };
}

/**
 * What stands between a deck and the board under it, built with the lower board's camera: a
 * hexagonal standoff under each post, and the deck's slab cast as a shadow from the lower board's
 * face up to its own top, so the ground under it is shaded as well, as the space under a board is dark.
 */
function underDeck(B: Build, d: Deck, below: Camera): Solid {
  const [bx, by, bz] = below.origin;
  const dx = d.x - bx, dy = d.y - by;
  const rise = d.z - bz;
  const out = newSolid('parts');
  out.casts.push({ ring: d.board.outline.map((v, i) => v + (i % 2 ? dy : dx)), h: rise });
  for (const [px, py] of d.posts) standoff(B, px - bx, py - by, rise - d.board.thickness, out);
  return out;
}

/** The screw heads on a deck's posts, in its own frame. */
function screws(B: Build, d: Deck): Solid {
  const out = newSolid('parts');
  for (const [px, py] of d.posts) screwHead(B, px - d.x, py - d.y, Math.floor(hash(Math.round(px * 100), Math.round(py * 100), B.set.seed, POST_SALT) * 1e9), out);
  return out;
}

/** Board art's mask, and the rings whose edges outline it: fills, and strokes wide enough to draw as two edges. */
type ArtMask = { art: ArtPrint; mask: Uint8Array; rings: number[][] };

/** Paint the artwork into a mask of its own, shape by shape, light paint clearing what dark paint laid. */
function artMask(paper: Paper, art: ArtPrint, wide: (w: number) => boolean): ArtMask {
  const mask = paper.mask();
  const rings: number[][] = [];
  for (const s of art.shapes) {
    if (s.fill) {
      paper.fillMask(mask, s.rings, s.fill === 'dark' ? 1 : 0);
      rings.push(...s.rings);
    }
    if (s.stroke && wide(s.width))
      for (const l of s.lines)
        for (const r of strokeRings(l, s.width / 2)) {
          paper.fillMask(mask, [r], s.stroke === 'dark' ? 1 : 0);
          rings.push(r);
        }
  }
  return { art, mask, rings };
}

/** Rings that keep the pour and the silkscreen off the artwork's dark shapes, by the copper's clearance or `c`. */
function artClearance(art: BoardArt, c = CLEARANCE): number[][] {
  const out: number[][] = [];
  if (art.motif) {
    const r = art.motif.frame;
    out.push(r, ...strokeRings([...r, r[0], r[1]], c));
  }
  const svg = art.motif ? art.motif.svg : art;
  for (const s of svg?.shapes ?? []) {
    if (s.fill === 'dark') for (const r of s.rings) out.push(r, ...strokeRings([...r, r[0], r[1]], c));
    if (s.stroke === 'dark') for (const l of s.lines) out.push(...strokeRings(l, s.width / 2 + c));
  }
  return out;
}

/**
 * Board art on the board's surface: the outline of what its mask holds, closely hatched as solid
 * copper or ink, and strokes too thin to draw as two edges as single lines.
 */
function drawArt(paper: Paper, M: ArtMask, onBoard: (x: number, y: number) => boolean, inner: Uint8Array): void {
  const { cam } = paper;
  const { art } = M;
  const silk = art.layer === 'silk';
  const pen = silk ? SILK : COPPER;
  const where = silk ? (x: number, y: number) => paper.on(inner, x, y) : onBoard;
  if (art.hatch && M.rings.length) paper.hatchGround(pen, silk ? 147 : 33, cam.gap(ART_MM), (x, y) => paper.on(M.mask, x, y) && where(x, y));
  outline(paper, pen, M.rings, M.mask, where);
  const wide = (w: number) => shows(cam, LOD.trace, w);
  const thin: Test = (x, y, d) => !paper.on(M.mask, x, y) && where(x, y) && paper.seen(x, y, d);
  for (const s of art.shapes) if (s.stroke === 'dark' && !wide(s.width)) for (const l of s.lines) paper.line3(pen, flat(l), thin);
}

/** Rings the pour keeps out of, `c` board mm round the copper, each to be filled on its own: round-cornered round pads, as a CAD tool clears them. */
function pourKeepOut(B: Build, board: Board, padRings: number[][], drops: { ring: number[] }[], c: number): number[][] {
  const out: number[][] = [];
  const round = (x: number, y: number, r: number) => circle(x, y, r, Math.max(10, segments(B, r)));
  board.pads.forEach((p, i) => {
    const ring = padRings[i];
    if (p.round && ring.length === 8) {
      // A square or diamond probe land needs clearance along its four edges and round its corners.
      out.push(ring, ...strokeRings([...ring, ring[0], ring[1]], c));
    } else out.push(p.round ? round(p.x, p.y, Math.max(p.hx, p.hy) + c) : roundBox(p.x, p.y, p.hx, p.hy, c, B));
  });
  for (const v of board.vias) out.push(round(v.x, v.y, v.d / 2 + c));
  for (const h of board.holes) out.push(round(h.x, h.y, h.ring + c));
  // Give strip copper crossing an open plane, corridor lanes and bank tracks alike, an extra pen width of breathing room at print scale.
  for (const t of board.traces) out.push(...strokeRings(t.pts, t.width / 2 + (t.strip ? 1.5 * c : c)));
  for (const d of drops) out.push(d.ring, ...strokeRings([...d.ring, d.ring[0], d.ring[1]], c));
  for (const [x, y] of board.fiducials) out.push(round(x, y, Math.max(1.5, 0.5 + c)));
  if (board.art) out.push(...artClearance(board.art, c));
  return out;
}

/** A box grown by `r` with round corners, counter-clockwise. */
function roundBox(x: number, y: number, hx: number, hy: number, r: number, B: Build): number[] {
  const n = Math.max(2, Math.ceil(segments(B, r) / 4));
  const out: number[] = [];
  const corners: [number, number, number][] = [[x + hx, y - hy, -Math.PI / 2], [x + hx, y + hy, 0], [x - hx, y + hy, Math.PI / 2], [x - hx, y - hy, Math.PI]];
  for (const [cx, cy, a0] of corners) for (let k = 0; k <= n; k++) {
    const a = a0 + (k / n) * (Math.PI / 2);
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return out;
}

/** A rectangle ring, counter-clockwise, from a centre and half sizes. */
function box(x: number, y: number, hx: number, hy: number): number[] {
  return [x - hx, y - hy, x + hx, y - hy, x + hx, y + hy, x - hx, y + hy];
}

/** A ring pushed out by `d` from its centroid's bounding box: near enough for pads and clearances. */
function grow(r: number[], d: number): number[] {
  let cx = 0, cy = 0;
  const n = r.length / 2;
  for (let i = 0; i < r.length; i += 2) {
    cx += r[i] / n;
    cy += r[i + 1] / n;
  }
  const out: number[] = [];
  for (let i = 0; i < r.length; i += 2) {
    const dx = r[i] - cx, dy = r[i + 1] - cy;
    out.push(r[i] + Math.sign(Math.round(dx * 1000)) * d, r[i + 1] + Math.sign(Math.round(dy * 1000)) * d);
  }
  return out;
}

/** A 2D polyline on the board's surface as 3D. */
function flat(pts: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 2) out.push(pts[i], pts[i + 1], 0);
  return out;
}

/**
 * Teardrops: where a trace leaves a pad or via, copper that narrows from the pad's width to the
 * trace's along the trace's way out, as fabs add to keep a drill from breaking out of the joint.
 * Each lies against the largest circle in the pad that touches where the trace leaves it.
 */
export function teardrops(board: Board): { ring: number[]; width: number }[] {
  type End = { x: number; y: number; hx: number; hy: number; round: boolean };
  const key = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
  const ends = new Map<string, End>();
  for (const p of board.pads) ends.set(key(p.x, p.y), { x: p.x, y: p.y, hx: p.hx, hy: p.hy, round: !!p.round });
  for (const v of board.vias) ends.set(key(v.x, v.y), { x: v.x, y: v.y, hx: v.d / 2, hy: v.d / 2, round: true });
  const inside = (e: End, x: number, y: number) => (e.round ? Math.hypot(x - e.x, y - e.y) <= Math.max(e.hx, e.hy) : Math.abs(x - e.x) <= e.hx && Math.abs(y - e.y) <= e.hy);
  const out: { ring: number[]; width: number }[] = [];
  for (const t of board.traces) {
    const n = t.pts.length / 2;
    const w = t.width / 2;
    for (const back of [false, true]) {
      const at = (k: number): [number, number] => { const i = back ? n - 1 - k : k; return [t.pts[i * 2], t.pts[i * 2 + 1]]; };
      const e = ends.get(key(...at(0)));
      if (!e) continue;
      // Where the trace leaves the pad: the first stretch that ends outside it, cut by halving.
      let k = 1;
      while (k < n && inside(e, ...at(k))) k++;
      if (k >= n) continue;
      let [ax, ay] = at(k - 1);
      const [bx, by] = at(k);
      for (let it = 0; it < 12; it++) {
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        if (inside(e, mx, my)) [ax, ay] = [mx, my];
      }
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-6) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
      const r0 = e.round ? Math.max(e.hx, e.hy) : Math.min(e.hx, e.hy);
      const ext = Math.min(len * 0.9, 1.2 * r0 + w);
      if (r0 < w * 1.3 || ext < w * 2) continue;
      // From the circle's tangent points to the trace's edges a little way out.
      const cx = ax - ux * r0, cy = ay - uy * r0;
      const L = r0 + ext;
      const ca = r0 / L, sa = Math.sqrt(1 - ca * ca);
      const qx = cx + ux * L, qy = cy + uy * L;
      const ring = [
        qx + nx * w, qy + ny * w,
        cx + r0 * (ux * ca + nx * sa), cy + r0 * (uy * ca + ny * sa),
        cx, cy,
        cx + r0 * (ux * ca - nx * sa), cy + r0 * (uy * ca - ny * sa),
        qx - nx * w, qy - ny * w,
      ];
      out.push({ ring, width: t.width });
    }
  }
  return out;
}

/** Where an edge with board normal (nx, ny) separates mask from no mask: an offset of a pixel and a half on the sheet. */
function across(paper: Paper, nx: number, ny: number): [number, number] {
  const c = paper.cam;
  const ox = c.s * (nx * c.cb - ny * c.sb);
  const oy = -c.s * c.sa * (nx * c.sb + ny * c.cb);
  const l = Math.hypot(ox, oy) || 1;
  const d = 1.6 / paper.ppm;
  return [(ox / l) * d, (oy / l) * d];
}

function edgeTest(paper: Paper, mask: Uint8Array, nx: number, ny: number, extra?: (x: number, y: number) => boolean): Test {
  const [ox, oy] = across(paper, nx, ny);
  return (x, y, d) => paper.on(mask, x + ox, y + oy) !== paper.on(mask, x - ox, y - oy) && (!extra || extra(x, y)) && paper.seen(x, y, d);
}

function groundSeg(paper: Paper, pen: number, ax: number, ay: number, bx: number, by: number, test: Test): void {
  const c = paper.cam;
  paper.seg(pen, c.sx(ax, ay), c.sy(ax, ay, 0), c.depth(ax, ay, 0), c.sx(bx, by), c.sy(bx, by, 0), c.depth(bx, by, 0), test);
}

/** The outline of the union of a mask's rings: only the edges with the mask on exactly one side. */
function outline(paper: Paper, pen: number, rings: number[][], mask: Uint8Array, extra?: (x: number, y: number) => boolean): void {
  for (const p of rings) {
    const n = p.length / 2;
    const sgn = ringArea(p) >= 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [ax, ay, bx, by] = [p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]];
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 1e-6) continue;
      groundSeg(paper, pen, ax, ay, bx, by, edgeTest(paper, mask, ((by - ay) / l) * sgn, (-(bx - ax) / l) * sgn, extra));
    }
    paper.end();
  }
}

/** Lettering on the board's surface, turned so it reads left to right on the sheet. */
function lettered(B: Build, t: Text): number[][] {
  const { cam } = B;
  let [dx, dy] = [t.dx, t.dy];
  let [nx, ny] = [-dy, dx];
  let [ox, oy] = [t.x, t.y];
  if (cam.cb * dx - cam.sb * dy < 0) {
    // Upside down on the sheet: turn it round its middle.
    ox += nx * t.h;
    oy += ny * t.h;
    [dx, dy, nx, ny] = [-dx, -dy, -nx, -ny];
  }
  return letter(t.text, 0, 0, { h: t.h, align: t.align, track: 0.3 }).map((s) => {
    const pts: number[] = [];
    for (let i = 0; i < s.length; i += 2) pts.push(ox + dx * s[i] - nx * s[i + 1], oy + dy * s[i] - ny * s[i + 1], 0);
    return pts;
  });
}

/** Hatch the shadows on the board, leaving out scraps too small to read as shade. */
function castShadows(paper: Paper, M: Masks, hatching?: ImageHatching): void {
  const { cam, W, H, ppm } = paper;
  const visible = paper.mask();
  let count = 0;
  for (let y = 0; y < H; y++) {
    const sy = paper.y0 + (y + 0.5) / ppm;
    const d = cam.groundDepth(sy);
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (M.shadow[i] && M.board[i] && paper.seen(paper.x0 + (x + 0.5) / ppm, sy, d)) {
        visible[i] = 1;
        count++;
      }
    }
  }
  const queue = new Uint32Array(count);
  const minimum = Math.ceil(cam.tone(1.2) ** 2 * ppm * ppm);
  for (let i = 0; i < visible.length; i++) {
    if (visible[i] !== 1) continue;
    let head = 0, tail = 1;
    queue[0] = i;
    visible[i] = 2;
    while (head < tail) {
      const at = queue[head++];
      const x = at % W, y = Math.floor(at / W);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) {
          const next = yy * W + xx;
          if (visible[next] !== 1) continue;
          visible[next] = 2;
          queue[tail++] = next;
        }
    }
    if (tail < minimum) for (let k = 0; k < tail; k++) visible[queue[k]] = 3;
  }
  paper.hatchGround(SHADOWS, 62, cam.tone(SHADOW_MM), (x, y) => paper.on(M.shadow, x, y) && paper.on(M.board, x, y) && paper.at(visible, x, y) !== 3, hatching);
}
