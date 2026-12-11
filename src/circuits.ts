/** Connected assemblies in their own board frame. Lengths are board millimetres. */
import { axes, cellAt, POUR, type Part, type Plan, type Pad } from './board';
import { footprint } from './footprints';
import type { Target } from './image-read';
import type { MaskField } from './image-masks';
import type { Camera } from './camera';
import type { ArtKeep } from './art';
import type { Flow } from './route';
import { straightRuns, strokePaths } from './strokes';
import {
  bindRecipe,
  localRecipes,
  channelRecipes,
  bufferedBus,
  drivers,
  rcStage,
  rcChannels,
  crossing,
  bus,
  pitch,
  site,
  type Recipe,
  type Wire,
  type Terminal,
  type Assembly,
  type Site,
} from './recipes';
import { partMix } from './part-mix';
import { partTypes } from './part-types';
import type { PartRules } from './part-rules';
import { hash } from './rng';
import type { Settings } from './settings';

type Rot = Part['rot'];
type Box = [number, number, number, number];
const turn = (rot: number) => (rot % 4) as Rot;

/** Fit complete recipes and reserve their routes together. */
export function assemble(
  plan: Plan,
  cam: Camera,
  set: Settings,
  flow: Flow,
  target: Target,
  free: (...box: Box) => boolean,
  reserve: (...box: Box) => void,
  put: (s: Site) => Part,
  parts: Part[],
  pads: Pad[],
  measure?: (groups: Assembly[]) => Float32Array,
  rules?: PartRules,
  strips?: { masks?: MaskField; paperClear?: (x: number, y: number) => boolean; art?: ArtKeep; report?: BankReport }
): Assembly[] {
  const groups: Assembly[] = [];
  // The quarter turn that lays a part's length across the sheet, as the placer reads it.
  const across: 0 | 1 = Math.abs(cam.cb) >= Math.abs(cam.sb) ? 0 : 1;
  const accepts = partMix(set, strips?.masks);
  const kept = partTypes(set.partsOff);
  if (strips ? (strips.masks?.peak('routing') ?? set.routing) <= 4 : !set.routing) return groups;
  const dark = (x: number, y: number) => {
    if (strips) {
      const c = cellAt(plan, x, y);
      return c >= 0 && (plan.asked?.[c] ?? -1) < 0 &&
        (strips.masks?.at('routing', x, y) ?? set.routing) > 4 && !strips.paperClear?.(x, y) && (flow.toneAt?.(x, y) ?? 1) < 0.68;
    }
    const i = Math.floor((cam.sx(x, y) - target.x0) / target.cell),
      j = Math.floor((cam.sy(x, y, 0) - target.y0) / target.cell);
    const k = j * target.W + i;
    return i >= 0 && j >= 0 && i < target.W && j < target.H && target.weight[k] > 0.3 && target.tone[k] < 0.94;
  };
  if (strips) {
    placeOnStrips(plan, flow, parts, pads, fit, dark, set, cam, strips.report);
    return groups;
  }
  // Distance to paper measures the width available on both flanks of a stroke.
  const { W, H, cell } = plan;
  const dist = new Float32Array(W * H);
  for (let k = 0; k < dist.length; k++)
    dist[k] = plan.weight[k] > 0.18 && plan.tone[k] < 0.76 ? Math.min((k % W) + 1, W - (k % W), 1 + Math.floor(k / W), H - Math.floor(k / W)) : 0;
  for (let k = 0; k < dist.length; k++) {
    if (k % W) dist[k] = Math.min(dist[k], dist[k - 1] + 1);
    if (k >= W) dist[k] = Math.min(dist[k], dist[k - W] + 1);
  }
  for (let k = dist.length - 1; k >= 0; k--) {
    if (k % W < W - 1) dist[k] = Math.min(dist[k], dist[k + 1] + 1);
    if (k < W * (H - 1)) dist[k] = Math.min(dist[k], dist[k + W] + 1);
  }
  const candidates = [];
  for (let k = 0; k < dist.length; k++)
    if (dist[k] > 0) {
      const x = plan.x0 + ((k % W) + 0.5) * cell,
        y = plan.y0 + (Math.floor(k / W) + 0.5) * cell;
      const i = Math.floor((cam.sx(x, y) - target.x0) / target.cell),
        j = Math.floor((cam.sy(x, y, 0) - target.y0) / target.cell);
      const q = j * target.W + i;
      const ridge = i >= 0 && j >= 0 && i < target.W && j < target.H ? (target.ridge[q] < 0 ? 0.12 : 0) + target.edge[q] * 0.04 : 0;
      const score = ridge + Math.min(5, dist[k]) * 0.15 + (1 - plan.tone[k]) + flow.strength[k] * 0.2 + hash(k, set.seed, 6599) * 0.3;
      candidates.push({ k, score });
    }
  candidates.sort((a, b) => b.score - a.score);
  let midtones = 0,
    painted = 0;
  for (let k = 0; k < plan.weight.length; k++)
    if (plan.weight[k] > 0.4) {
      painted++;
      if (plan.tone[k] > 0.15 && plan.tone[k] < 0.85) midtones++;
    }
  const photographic = midtones > painted * 0.38;
  const groupLimit = Math.max(
    3,
    Math.min(120, Math.round(((candidates.length * cell * cell) / (photographic ? 460 : 110)) * (1 + 0.5 * set.density)))
  );
  const recipes = localRecipes();
  const bundles: Recipe[] = [];
  const extraRouting = Math.min(1, Math.max(0, (set.routing - 2) / 2));
  const longRouting = Math.max(0, (set.routing - 4) / 8);
  const lanes = Math.max(1, Math.round(4 * Math.min(1, set.routing) + 4 * extraRouting));
  for (let n = lanes; n >= 1; n--) {
    for (const length of [32, 16, 8])
      for (const offset of [length - 4, 2, 4 - length]) {
        if (n > 1 && (pitch * 2 * cam.sa * cam.s) / Math.SQRT2 < set.penWidth * 1.6) continue;
        if (n >= 3 && length >= 16) bundles.push(bufferedBus(n, length, offset));
        bundles.push(bus(n, length, offset));
        if (n > 1) bundles.push(bus(n, length, offset, 'sip'));
        if (n === 3 && (cam.s * cam.sa * 0.95) / Math.SQRT2 > set.penWidth * 1.6) bundles.push(drivers(length, offset));
      }
  }

  function fit(recipe: Recipe, x: number, y: number, rot: Rot): boolean {
    const [u, v, a, b] = axes(rot);
    const tx = (i: number, j: number) => x + u * i + a * j;
    const ty = (i: number, j: number) => y + v * i + b * j;
    const sites: Site[] = [];
    const boxes: Box[] = [];
    for (const s of recipe.sites) {
      const px = tx(s.x, s.y),
        py = ty(s.x, s.y),
        rr = turn(s.rot + rot);
      if (strips) {
        // Draw the whole bank's technology and density once, then check them at each component site.
        const era = strips.masks?.at('era', px, py) ?? set.era;
        const density = strips.masks?.at('density', px, py) ?? set.density;
        if (era > hash(Math.round(x / pitch), Math.round(y / pitch), set.seed, 6743) ||
            hash(Math.round(x / pitch), Math.round(y / pitch), set.seed, 6749) >= 0.5 + 0.5 * density) return false;
      }
      if (kept && !kept(s.kind, s.size)) return false;
      // A recipe needs its own parts: one a rule turns away, by size, likelihood or turn, turns
      // the recipe away, and another of its turns is tried. Each is drawn once where the recipe would stand.
      if (rules && (rules.refuses(s, px, py, [x, y]) || rules.turned(s, rr, px, py, [x, y], across) !== rr)) return false;
      const f = footprint(s.kind, s.size),
        cx = rr % 2 ? f.hw : f.hl,
        cy = rr % 2 ? f.hl : f.hw;
      if (accepts && !accepts(cx, cy, px, py)) return false;
      if (!free(px - cx, py - cy, px + cx, py + cy)) return false;
      if (boxes.some(([l, d, r, t]) => px + cx + 0.25 > l && px - cx - 0.25 < r && py + cy + 0.25 > d && py - cy - 0.25 < t)) return false;
      boxes.push([px - cx, py - cy, px + cx, py + cy]);
      const scale = strips?.masks?.at('heightScale', px, py) ?? set.heightScale;
      const shift = (f.h * scale * cam.ca) / cam.sa;
      // The footprint includes a clearance rim around the actual body and pads.
      const ix = Math.max(0, cx - 0.2),
        iy = Math.max(0, cy - 0.2);
      for (const z of [0, shift])
        for (const i of [-ix, 0, ix]) for (const j of [-iy, 0, iy]) if (!dark(px + i + z * cam.sb, py + j + z * cam.cb)) return false;
      if (strips) {
        // Scan the swept footprint, including raised bodies projected over a stroke's edge.
        const step = Math.min(0.4, target.cell / cam.s);
        const dx = shift * cam.sb, dy = shift * cam.cb;
        const l = px - ix + Math.min(dx, 0), t = py - iy + Math.min(dy, 0);
        const w = 2 * ix + Math.abs(dx), h = 2 * iy + Math.abs(dy);
        if (strips.art?.hits(l, t, l + w, t + h)) return false;
        const nx = Math.max(1, Math.ceil(w / step)), ny = Math.max(1, Math.ceil(h / step));
        for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
          if (!dark(l + w * i / nx, t + h * j / ny)) return false;
        }
      }
      sites.push({ ...s, x: px, y: py, rot: rr });
    }
    const corridors: Box[] = [];
    const connections = recipe.wires.map((w) => {
      const pts: number[] = [];
      for (let i = 0; i < w.pts.length; i += 2) pts.push(tx(w.pts[i], w.pts[i + 1]), ty(w.pts[i], w.pts[i + 1]));
      const h = w.bridge;
      const bridge: Wire['bridge'] = h ? [tx(h[0], h[1]), ty(h[0], h[1]), tx(h[2], h[3]), ty(h[2], h[3])] : undefined;
      return { ...w, pts, bridge, width: strips ? w.width * set.traceWidth : w.width };
    });
    for (const { pts, width } of connections)
      for (let j = 2; j < pts.length; j += 2) {
        const dx = pts[j] - pts[j - 2],
          dy = pts[j + 1] - pts[j - 1];
        const step = strips ? Math.min(0.4, target.cell / cam.s) : 0.8;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step)),
          r = width / 2 + 0.55;
        for (let i = 0; i <= steps; i++) {
          const px = pts[j - 2] + (dx * i) / steps,
            py = pts[j - 1] + (dy * i) / steps;
          const box: Box = [px - r, py - r, px + r, py + r];
          if (!dark(px, py) || !free(...box)) return false;
          if (strips && dx * dx + dy * dy > 0) {
            const h = width / (2 * Math.hypot(dx, dy));
            if (!dark(px - dy * h, py + dx * h) || !dark(px + dy * h, py - dx * h)) return false;
          }
          corridors.push(box);
        }
      }
    // Leave two pitches for traces to escape existing pads before committing a strip that fits.
    if (strips && sites.some(s => pads.some(p => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 < (2 * pitch) ** 2))) return false;
    const first = parts.length;
    const placed = sites.map(put);
    for (const box of boxes) reserve(...box);
    for (const box of corridors) reserve(...box);
    const group = bindRecipe(recipe, connections, placed, pads, first, rot);
    // Each resistor feeds the signal side of its shunt capacitor.
    if (strips) {
      group.onStrip = true;
      for (const c of group.connections) pads[c.to].role = 'sig';
    }
    groups.push(group);
    return true;
  }

  // Walking a medial line gives a stepped route even where a letter curves away from a grid axis.
  const pathStep = pitch * Math.max(1, Math.ceil(Math.max(-plan.x0, -plan.y0) / (210 * pitch)));
  const paths = strokePaths(-plan.x0, -plan.y0, pathStep, dark);
  function fitStroke(path: number[], start: number, end: number, dx = 0, dy = 0): boolean {
    const pts = path.slice(start, end + 2);
    const last = pts.length - 2;
    const x = pts[0],
      y = pts[1];
    for (let i = 0; i < pts.length; i += 2) {
      pts[i] -= x;
      pts[i + 1] -= y;
    }
    if (Math.hypot(pts[last], pts[last + 1]) < 2.5) return false;
    const sites = [site('tp', [1.15], 0, 0), site('tp', [1.15], pts[last] / pitch, pts[last + 1] / pitch)];
    // A strip too thin for a package can still carry a measured supply line between test pads.
    const recipe = { name: 'test rail', sites, wires: [{ from: [0, 0] as Terminal, to: [1, 0] as Terminal, pts, width: 0.5 }] };
    return fit(recipe, x + dx, y + dy, 0);
  }
  // Score both arms against the flanks before choosing which bundle continues on top.
  const tone = (x: number, y: number) => {
    const k = cellAt(plan, x, y);
    return k < 0 || !plan.weight[k] ? 1 : plan.tone[k];
  };
  const crossings = [crossing(42), crossing(30), crossing(20), crossing(12)];
  if (set.routing >= 0.75) {
    const junctions = candidates
      .map(({ k }) => {
        const x = Math.round((plan.x0 + ((k % W) + 0.5) * cell) / pitch) * pitch;
        const y = Math.round((plan.y0 + (Math.floor(k / W) + 0.5) * cell) / pitch) * pitch;
        let best = 0,
          rot: Rot = 0;
        for (const d of [8, 16, 24, 32]) {
          const a = tone(x - d, y - d) + tone(x + d, y + d),
            b = tone(x + d, y - d) + tone(x - d, y + d);
          const flank = tone(x - d, y) + tone(x + d, y) + tone(x, y - d) + tone(x, y + d);
          const score = flank / 4 - Math.max(a, b) / 2;
          if (score > best) {
            best = score;
            rot = a <= b ? 0 : 1;
          }
        }
        return { x, y, score: best, rot };
      })
      .filter((j) => j.score > 0.14)
      .sort((a, b) => b.score - a.score);
    junctions.slice(0, 80).some(({ x, y, rot }) => crossings.some((r) => fit(r, x, y, rot)));
  }
  // Reserve parallel, pad-to-pad runs while there is still room to cross several blocks.
  if (longRouting > 0 && candidates.length) {
    const span = Math.max(-plan.x0, -plan.y0) * 2;
    const longest = Math.max(8, Math.round(span * (0.25 + 0.6 * longRouting) / pitch));
    const trials = Math.min(candidates.length, 320);
    const budget = Math.ceil(longRouting * 12);
    let placed = 0;
    for (const fraction of [1, 0.65, 0.4]) {
      const length = Math.max(8, Math.round(longest * fraction));
      const banks = [3, 2, 1].flatMap(n => [0.45, -0.45, 0, 0.85, -0.85].map(slope => bus(n, length, Math.round(slope * length))));
      for (let t = 0; t < trials && placed < budget; t++) {
        const { k } = candidates[Math.floor(t * candidates.length / trials)];
        const x = Math.round((plan.x0 + ((k % W) + 0.5) * cell) / pitch) * pitch;
        const y = Math.round((plan.y0 + (Math.floor(k / W) + 0.5) * cell) / pitch) * pitch;
        if (!free(x - 1, y - 1, x + 1, y + 1)) continue;
        const first = turn(Math.round(Math.atan2(flow.dy[k], flow.dx[k]) / (Math.PI / 2)) + 4);
        if (banks.some(bank => [0, 2, 1, 3].some(d => fit(bank, x, y, turn(first + d))))) placed++;
      }
      if (placed === budget) break;
    }
  }
  function layRails(path: number[]) {
    for (let start = 0; start + 6 < path.length;) {
      let end = Math.min(path.length - 2, start + 48 + 2 * Math.round(72 * longRouting));
      while (end >= start + 6 && !fitStroke(path, start, end)) end -= 2;
      if (longRouting > 0 && end - start >= 16) {
        const dx = path[end] - path[start], dy = path[end + 1] - path[start + 1];
        const alongX = Math.abs(dx) >= Math.abs(dy);
        for (let lane = 1; lane <= Math.ceil(3 * longRouting); lane++)
          for (const side of [-1, 1]) {
            const offset = pitch * 2 * lane * side;
            fitStroke(path, start, end, alongX ? 0 : offset, alongX ? offset : 0);
          }
      }
      start = end >= start + 6 ? end + 4 : start + 2;
    }
  }
  // At high routing, give long image strokes room for copper before filling the flanks with parts.
  const later: number[][] = [];
  const beforeRails = groups.length;
  for (const [i, path] of paths.entries()) {
    if (extraRouting && path.length >= 16 && hash(i, set.seed, 6727) < extraRouting) layRails(path);
    else later.push(path);
  }
  // Find uninterrupted strips in the remaining picture. Try the longest first and recheck
  // each strip against copper reserved since the scan, including both terminal courtyards.
  if (longRouting > 0 && set.smallParts > 0) {
    const nx = Math.floor(-plan.x0 / pathStep), ny = Math.floor(-plan.y0 / pathStep);
    const minLength = Math.max(10, Math.max(nx, ny) * pathStep * 0.22);
    const runs = straightRuns(nx, ny, pathStep, minLength, (x, y) => dark(x, y) && free(x - 0.8, y - 0.8, x + 0.8, y + 0.8));
    let made = 0;
    const limit = Math.ceil(Math.min(32, Math.max(nx, ny)) * longRouting);
    for (const { x, y, dx, dy, steps } of runs) {
      for (const trim of [0, 1, 3]) {
        if ((steps - 1 - 2 * trim) * Math.hypot(dx, dy) < minLength) break;
        const end = steps - trim - 1;
        if (fitStroke([x + trim * dx, y + trim * dy, x + end * dx, y + end * dy], 0, 2)) {
          made++;
          break;
        }
      }
      if (made >= limit) break;
    }
  }
  const earlyRails = groups.length - beforeRails;
  const stride = Math.max(1, Math.ceil(candidates.length / 3000));
  for (let i = 0; i < candidates.length; i += stride) {
    const k = candidates[i].k;
    const x = Math.round((plan.x0 + ((k % W) + 0.5) * cell) / pitch) * pitch;
    const y = Math.round((plan.y0 + (Math.floor(k / W) + 0.5) * cell) / pitch) * pitch;
    if (!free(x - 1, y - 1, x + 1, y + 1)) continue;
    const heading = turn(Math.round(Math.atan2(flow.dy[k], flow.dx[k]) / (Math.PI / 2)) + 4);
    const rotations = [heading, turn(heading + 2), turn(heading + 1), turn(heading + 3)];
    const tryRecipe = (r: Recipe) => rotations.some((rot) => fit(r, x, y, rot));
    const index = Math.floor(hash(k, set.seed, 6598) * recipes.length);
    const order = recipes.slice(index).concat(recipes.slice(0, index));
    const local = () => order.some(tryRecipe);
    const bank = () => bundles.some(tryRecipe);
    if (
      groups.length - earlyRails < groupLimit &&
      dist[k] * cell > 12 &&
      groups.length % 4 === 1 &&
      order.some((r) => ['backup supply', 'controller', 'power filter'].includes(r.name) && tryRecipe(r))
    )
      continue;
    const preferBus = extraRouting > 0 && hash(k, set.seed, 6721) < extraRouting;
    if (preferBus || (groups.length % 3 === 0 && (!photographic || flow.strength[k] > 0.42))) {
      if (!bank()) local();
    } else if (!local()) bank();
    if (groups.length - earlyRails >= groupLimit) break;
  }
  // Fill the measured gaps with short rows of low packages. Each resistor feeds a capacitor.
  if (measure && set.likeness > 0) {
    const drawn = measure(groups);
    const channels = channelRecipes();
    const points = [];
    const step = pitch * Math.max(1, Math.round(1.5 / cam.s));
    const stride = Math.max(1, Math.ceil((Math.sqrt(W * H) * cell) / step / 300));
    const spacing = step * stride;
    for (let y = Math.ceil(plan.y0 / spacing) * spacing; y < -plan.y0; y += spacing)
      for (let x = Math.ceil(plan.x0 / spacing) * spacing; x < -plan.x0; x += spacing) {
        if (!dark(x, y) || !free(x - 0.7, y - 0.4, x + 0.7, y + 0.4)) continue;
        const k = Math.floor((cam.sy(x, y, 0) - target.y0) / target.cell) * target.W + Math.floor((cam.sx(x, y) - target.x0) / target.cell);
        const miss = drawn[k] - target.tone[k];
        if (miss > 0.15) points.push({ x, y, score: miss + 0.1 * hash(Math.round(x / pitch), Math.round(y / pitch), set.seed, 6597) });
      }
    points.sort((a, b) => b.score - a.score);
    let added = 0;
    // Interleave cells so a single underdrawn patch cannot spend the whole correction budget.
    const visits = new Map<number, number>();
    for (const p of points) {
      const k = cellAt(plan, p.x, p.y);
      const n = visits.get(k) ?? 0;
      visits.set(k, n + 1);
      p.score -= n * 0.12;
    }
    points.sort((a, b) => b.score - a.score);
    const cap = Math.ceil(32 + 150 * set.likeness);
    // Give the larger silhouettes first choice of a legal centre before smaller parts fill their exits.
    const sizeOf = (recipe: Recipe) =>
      recipe.sites.reduce((sum, s) => {
        const f = footprint(s.kind, s.size);
        return sum + 4 * f.hl * f.hw;
      }, 0);
    const ranked = channels.map((r) => ({ r, area: sizeOf(r) }));
    for (const [lo, hi] of painted > W * H * 0.45
      ? [[0, Infinity]]
      : [
          [22, Infinity],
          [10, 22],
          [0, 10],
        ]) {
      const tier = ranked.filter((q) => q.area >= lo && q.area < hi).map((q) => q.r);
      for (const { x, y } of points) {
        if (!free(x - 0.7, y - 0.4, x + 0.7, y + 0.4)) continue;
        const k = cellAt(plan, x, y);
        const rot = k >= 0 && Math.abs(flow.dy[k]) > Math.abs(flow.dx[k]) ? 1 : 0;
        const rotations = [rot, turn(rot + 1), turn(rot + 2), turn(rot + 3)];
        if (tier.some((r) => rotations.some((rr) => fit(r, x, y, rr as Rot)))) added++;
        if (added === cap) break;
      }
      if (added === cap) break;
    }
  }
  for (const path of later) layRails(path);
  return groups;
}

/**
 * The first check that stopped a pour cell from offering a bank site: the picture's direction is
 * too weak, the ground isn't dark and open to routing, the stroke doesn't run dark 5 mm either
 * way, a flank isn't lighter, a part stands within two pitches, or signal parts already stand
 * before and after it. `candidate` passed them all.
 */
export type BankStop = 'direction' | 'tone' | 'along' | 'flank' | 'part' | 'served' | 'candidate';
/** What ended a candidate: placed, every recipe failed to fit, an earlier bank stood too near, the limit per board, or it missed the shortlist. */
export type BankOutcome = 'placed' | 'fit' | 'spacing' | 'limit' | 'shortlist';
/** The bank pass's account of each pour cell and candidate, in board mm, for the draw lab. */
export type BankReport = { cells: { x: number; y: number; stop: BankStop }[]; candidates: { x: number; y: number; outcome: BankOutcome }[] };

/** Find open ground following a dark stroke with paper on both flanks and too few signal pads to connect across it. */
function placeOnStrips(
  plan: Plan, flow: Flow, parts: Part[], pads: Pad[],
  fit: (recipe: Recipe, x: number, y: number, rot: Rot) => boolean,
  dark: (x: number, y: number) => boolean, set: Settings, cam: Camera, report?: BankReport
): void {
  const toneAt = flow.toneAt;
  if (!toneAt) return;
  const candidates: { x: number; y: number; ux: number; uy: number; score: number }[] = [];
  const stop = (x: number, y: number, why: BankStop) => report?.cells.push({ x, y, stop: why });
  for (let c = 0; c < plan.zone.length; c++) {
    if (plan.zone[c] !== POUR) continue;
    const x = Math.round((plan.x0 + (c % plan.W + 0.5) * plan.cell) / pitch) * pitch;
    const y = Math.round((plan.y0 + (Math.floor(c / plan.W) + 0.5) * plan.cell) / pitch) * pitch;
    if (flow.strength[c] < 0.2) { stop(x, y, 'direction'); continue; }
    if (!dark(x, y)) { stop(x, y, 'tone'); continue; }
    const ux = flow.dx[c], uy = flow.dy[c];
    // A flat dark plane has no bright banks. A thin edge has a bright bank on only one side.
    let left = 0, right = 0, centre = 0, pour = 0, along = true;
    for (const offset of [-4 * pitch, 0, 4 * pitch]) {
      const px = x + ux * offset, py = y + uy * offset;
      if (!dark(px, py)) { left = right = 0; along = false; break; }
      centre += toneAt(px, py) ?? 1;
      if (plan.zone[cellAt(plan, px, py)] === POUR) pour++;
      for (const side of [-1, 1]) {
        let light = 0;
        for (let flank = 3; flank <= 6; flank++) {
          const reach = side * flank * pitch;
          light = Math.max(light, toneAt(px - uy * reach, py + ux * reach) ?? 1);
        }
        if (side < 0) left += light;
        else right += light;
      }
    }
    const flank = Math.min(left, right) / 3;
    if (!along || pour < 2) { stop(x, y, 'along'); continue; }
    if (flank < 0.6 || flank - centre / 3 < 0.25) { stop(x, y, 'flank'); continue; }
    let before = false, after = false, room = 24;
    for (const part of parts) {
      const dx = part.x - x, dy = part.y - y;
      const distance = Math.hypot(Math.max(0, Math.abs(dx) - part.cx), Math.max(0, Math.abs(dy) - part.cy));
      room = Math.min(room, distance);
      if (room < 2 * pitch) break;
      const along = dx * ux + dy * uy;
      if (Math.abs(along) > 22 || Math.abs(dx * uy - dy * ux) > 4 || !part.pads.some(k => pads[k].role === 'sig' && pads[k].out)) continue;
      if (along < 0) before = true;
      else after = true;
    }
    if (room < 2 * pitch) { stop(x, y, 'part'); continue; }
    if (before && after) { stop(x, y, 'served'); continue; }
    stop(x, y, 'candidate');
    candidates.push({ x, y, ux, uy, score: flank * flow.strength[c] * room });
  }
  candidates.sort((a, b) => b.score - a.score);
  // Each shortlisted candidate's last outcome; one still fitting when the limit is reached was ended by it.
  const outcome: BankOutcome[] = candidates.map((_, i) => (i < 96 ? 'fit' : 'shortlist'));
  const account = (limited: boolean) => {
    if (report) candidates.forEach(({ x, y }, i) => report.candidates.push({ x, y, outcome: limited && outcome[i] === 'fit' ? 'limit' : outcome[i] }));
  };
  const made: { x: number; y: number }[] = [];
  const gap = pitch / Math.SQRT2 - 0.2 * set.traceWidth;
  const channels = gap >= 0.05 && gap * cam.sa * cam.s >= set.penWidth * 1.6 ? [3, 2, 1] : [1];
  // Try a complete, readable bank over the longest span first. A single RC stage fits narrower strokes.
  const shortlist = candidates.slice(0, 96);
  for (const n of channels) for (const run of [12, 9, 6]) {
    for (const [i, { x, y, ux, uy }] of shortlist.entries()) {
      if (outcome[i] === 'placed') continue;
      if (made.some(p => Math.hypot(p.x - x, p.y - y) < 12 * pitch)) { outcome[i] = 'spacing'; continue; }
      const rot = Math.abs(ux) >= Math.abs(uy) ? 0 : 1;
      const slope = rot === 0 ? uy / ux : -ux / uy, rise = Math.round(run * slope);
      const ox = x - Math.round((rot === 0 ? run : -rise - (n - 1)) / 2) * pitch;
      const oy = y - Math.round((rot === 0 ? rise + (n - 1) : run) / 2) * pitch;
      const recipe = n === 1 ? rcStage(run, rise) : rcChannels(n, run, rise);
      if ([0, -pitch, pitch].some(offset => fit(recipe, ox + rot * offset, oy + (1 - rot) * offset, rot))) {
        made.push({ x, y });
        outcome[i] = 'placed';
      } else outcome[i] = 'fit';
      if (made.length === 3) return account(true);
    }
  }
  account(false);
}
