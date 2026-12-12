/**
 * A generated note takes one clear patch for both the illustration and the lettering. Auto
 * chooses it after zoning, while there's still time to lay parts and copper round the patch.
 */
import { ART_CLEARANCE, ArtKeep, artPrint, artTransform, type ArtGeometry, type BoardArt } from './art';
import { MOTIFS, MOTIF_VARIATIONS, makeMotif, type MotifId } from './art-library';
import { BARE, CORE, LOGIC, PASSIVES, POUR, POWER, TRACES, ZONES, cellAt, type Plan } from './board';
import type { Camera } from './camera';
import { apply, scaleOf, type Affine, type PictureMap } from './image-map';
import type { MaskField } from './image-masks';
import type { Target } from './image-read';
import { ImageSpace } from './image-space';
import { LOD, shows } from './lod';
import { hash } from './rng';
import type { MotifSettings, Settings } from './settings';
import type { Deck } from './stack';

const DESIGN_SALT = 9083, VERSION_SALT = 9091, SITE_SALT = 9103;
const copperDesigns: readonly MotifId[] = [
  'ground', 'binary', 'resistor', 'bus', 'snail', 'heart',
  'fish', 'gate', 'trail', 'octopus', 'patch', 'shorts',
];

type Site = {
  map: PictureMap;
  size: [number, number];
  cam: Camera;
  plan: Plan;
  field?: MaskField;
  target: Target;
  cutoffs?: Float32Array;
  pins: readonly { x: number; y: number }[];
  decks: readonly Deck[];
  svg?: BoardArt;
};

/** Give the board's busiest blocks a say in the joke, without always telling the same one. */
function chooseDesign(set: Settings, { plan, decks, field }: Site): MotifId {
  const share = ZONES.map(() => 0);
  const localEra = field?.varies('era') ? field : undefined;
  let total = 0, throughHole = 0;
  for (let i = 0; i < plan.zone.length; i++) {
    share[plan.zone[i]] += plan.weight[i];
    total += plan.weight[i];
    if (localEra) {
      const x = plan.x0 + (i % plan.W + 0.5) * plan.cell, y = plan.y0 + (Math.floor(i / plan.W) + 0.5) * plan.cell;
      throughHole += plan.weight[i] * localEra.at('era', x, y);
    }
  }
  const era = localEra && total ? throughHole / total : set.era;
  for (let i = 0; i < share.length; i++) share[i] /= Math.max(1, total);
  const weights: Record<MotifId, number> = {
    smoke: 1 + 22 * share[POWER],
    bug: 1 + 7 * share[LOGIC],
    ground: 1 + 6 * share[POUR],
    resistor: 1 + 7 * share[PASSIVES],
    scope: 1 + 6 * share[TRACES],
    cat: 1 + 15 * share[CORE],
    coffee: 1 + 2 * era,
    warranty: 1 + Number(set.mountingHoles),
    led: 1 + set.subCircuits * 3,
    radio: decks.some((d) => d.role === 'radio') ? 10 : 1,
    binary: 1 + 10 * share[CORE] + 3 * share[LOGIC],
    battery: 1 + 16 * share[POWER],
    bus: 1 + 8 * share[TRACES],
    bread: 1 + 2 * era,
    fan: 1 + 10 * share[POWER] + 7 * share[CORE],
    volume: decks.some((d) => d.role === 'panel') ? 8 : 1 + 4 * share[PASSIVES],
    snail: 1 + 3 * set.meanders,
    ghost: 1 + 4 * share[BARE],
    duck: 1 + 6 * share[LOGIC],
    watchdog: 1 + 13 * share[CORE],
    display: 1 + 4 * share[LOGIC] + era,
    heart: 1 + 5 * share[POUR],
    floppy: decks.some((d) => d.role === 'memory') ? 9 : 1 + 2 * era,
    crystal: 1 + 8 * share[CORE] + 3 * share[PASSIVES],
    ram: decks.some((d) => d.role === 'memory') ? 9 : 1 + 8 * share[CORE],
    bee: 1 + 6 * share[PASSIVES],
    fish: 1 + 12 * share[POWER],
    mouse: 1 + 5 * share[LOGIC],
    tombstone: 1 + 5 * share[PASSIVES] * (1 - era),
    cap: 1 + 8 * share[POWER] + era,
    storm: 1 + 5 * share[POUR],
    plug: decks.some((d) => d.role === 'connectors') ? 8 : 1 + set.connectors,
    gate: 1 + 8 * share[LOGIC],
    trail: 1 + 6 * share[TRACES] + 2 * set.meanders,
    tape: 1 + 2 * era,
    iron: 1 + 2 * era,
    ship: 1 + 5 * share[POUR],
    octopus: 1 + 8 * share[TRACES] + 4 * share[CORE],
    owl: 1 + 5 * share[LOGIC],
    dino: 1 + 3 * era,
    tv: 1 + 2 * era,
    meter: decks.some((d) => d.role === 'sensors') ? 8 : 1 + 4 * share[PASSIVES],
    speaker: 1 + set.subCircuits * 3,
    button: decks.some((d) => d.role === 'panel') ? 8 : 1 + set.connectors,
    satellite: decks.some((d) => d.role === 'radio') ? 9 : 1,
    patch: 1 + 6 * share[TRACES],
    shorts: 1 + 13 * share[POWER],
    egg: 1 + 4 * share[BARE],
  };
  let roll = hash(set.seed, DESIGN_SALT) * MOTIFS.reduce((n, m) => n + weights[m.id], 0);
  for (const m of MOTIFS) if ((roll -= weights[m.id]) < 0) return m.id;
  return MOTIFS[0].id;
}

/** The margin keeps even a wide pen clear and leaves air around the words. */
function frameOf(geo: ArtGeometry, transform: Affine): number[] {
  const x = geo.w / 2 + 0.055, y = geo.h / 2 + 0.055;
  return [...apply(transform, -x, y), ...apply(transform, x, y), ...apply(transform, x, -y), ...apply(transform, -x, -y)];
}

/** Score a small grid over each patch. Favour quiet, light ground a little way in from an edge. */
function findSite(site: Site, set: Settings, geo: ArtGeometry, capHeight: number, turn: number) {
  const { map, size: [hw, hh], cam, plan, target, cutoffs, svg, pins, decks } = site;
  const [l, t, r, b] = map.visible;
  // Past the edge the picture lies flat on the sheet. On a whole board its height is foreshortened.
  const unit = scaleOf(artTransform(map, 0, 0, 1, turn)) * (map.edge ? cam.sa : Math.sqrt(cam.sa));
  const ideal = Math.min(0.36, Math.max(0.08, cam.gap(3.2) / (unit * cam.s * capHeight)));
  const space = cutoffs || set.imagePreserveSpace || decks.length
    ? new ImageSpace(target, cutoffs ?? (set.imagePreserveSpace ? set.imageHighlight : 1), cam.nib)
    : undefined;
  const rim = Math.max(1, cam.nib / (cam.s * cam.sa));
  const holes = set.boardEdge && set.mountingHoles && Math.min(hw, hh) > 18;
  const steps = 32;
  for (const fraction of [1, 0.8, 0.62, 0.48]) {
    const size = Math.round(ideal * fraction * 10000) / 10000;
    if (size < 0.05 || !shows(cam, LOD.designator, unit * size * capHeight)) break;
    const frame = frameOf(geo, artTransform(map, 0, 0, size, turn));
    // Every candidate at this size has the same half extents, both on the board and on paper.
    const [ox, oy] = apply(map.toBoard, 0, 0);
    let dx = 0, dy = 0, sx = 0, sy = 0;
    for (let i = 0; i < frame.length; i += 2) {
      const x = frame[i] - ox, y = frame[i + 1] - oy;
      dx = Math.max(dx, Math.abs(x));
      dy = Math.max(dy, Math.abs(y));
      sx = Math.max(sx, Math.abs(cam.sx(x, y) - cam.cx));
      sy = Math.max(sy, Math.abs(cam.sy(x, y, 0) - cam.cy));
    }
    let best = -Infinity, result: Pick<MotifSettings, 'x' | 'y' | 'size'> | undefined;
    for (let j = 1; j < steps; j++) for (let i = 1; i < steps; i++) {
      const u = (l + (r - l) * i / steps) / map.w, v = (t + (b - t) * j / steps) / map.h;
      const [x, y] = apply(map.toBoard, u * map.w, v * map.h);
      const ex = hw - Math.abs(x) - dx, ey = hh - Math.abs(y) - dy;
      if (ex < rim || ey < rim || (holes && ex < 13 && ey < 9) || (ex < set.cornerRadius && ey < set.cornerRadius)) continue;
      const px = cam.sx(x, y), py = cam.sy(x, y, 0);
      if (!cam.panels.some(([x0, y0, x1, y1]) => px - sx >= x0 && px + sx <= x1 && py - sy >= y0 && py + sy <= y1)) continue;
      if (space && !space.keepsBox(px - sx, py - sy, px + sx, py + sy)) continue;
      if (pins.some((p) => Math.abs(p.x - x) <= dx + 6 && Math.abs(p.y - y) <= dy + 6)) continue;
      if (decks.some((d) => Math.abs(d.x - x) <= dx + d.board.hw + 3 && Math.abs(d.y - y) <= dy + d.board.hh + 3)) continue;
      if (svg?.keep.hits(x - dx, y - dy, x + dx, y + dy)) continue;

      let score = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
        const k = cellAt(plan, x + a * dx / 2, y + b * dy / 2);
        if (k < 0 || (plan.asked?.[k] ?? -1) >= 0) continue;
        const zone = plan.zone[k];
        score += (zone === BARE ? 1 : zone === POUR ? 0.55 : 0) + plan.tone[k];
      }
      const edge = Math.min(i, j, steps - i, steps - j) / steps;
      score += hash(i, j, set.seed, SITE_SALT) - 10 * Math.abs(edge - 0.15);
      if (score > best) {
        best = score;
        result = { x: u, y: v, size };
      }
    }
    if (result) return result;
  }
}

/** Choose an illustrated note for the main board and pass its exact settings back for editing. */
export function autoMotif(set: Settings, site: Site): BoardArt | undefined {
  const id = chooseDesign(set, site);
  const variation = Math.floor(hash(set.seed, site.plan.W, site.plan.H, VERSION_SALT) * MOTIF_VARIATIONS);
  // Turn by a quarter turn at a time so the letters read towards the right on the sheet.
  const turn = site.map.edge ? [0, -90, 180, 90][Math.round(set.bearing / 90) % 4] : 0;
  const layer = copperDesigns.includes(id) ? 'copper' : 'silk';
  const { geometry, capHeight } = makeMotif(id, variation);
  const spot = findSite(site, set, geometry, capHeight, turn);
  if (!spot) return site.svg;
  return placeMotif({ mode: 'manual', id, variation, message: '', turn, layer, line: 1, ...spot }, site.map, site.size, site.svg, geometry);
}

/** Lay out a note at a known position, retaining the original SVG and its own pen if there is one. */
export function placeMotif(m: MotifSettings, map: PictureMap, [hw, hh]: [number, number], svg?: BoardArt, geometry = makeMotif(m.id, m.variation, m.message).geometry): BoardArt {
  const transform = artTransform(map, m.x, m.y, m.size, m.turn);
  const print = artPrint(geometry, transform, m.layer, true, m.line);
  const frame = frameOf(geometry, transform);
  // Reserve the counters and spaces as well as the strokes. The frame itself never goes to a pen.
  const keep = new ArtKeep([{ rings: [frame], lines: [], fill: 'dark', stroke: null, width: 0 }], hw, hh, ART_CLEARANCE);
  if (svg) for (let i = 0; i < keep.cells.length; i++) keep.cells[i] |= svg.keep.cells[i];
  return { ...print, keep, motif: { settings: m, frame, svg } };
}
