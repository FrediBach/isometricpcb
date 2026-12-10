/** Connected assemblies in their own board frame. Lengths are board millimetres. */
import { axes, cellAt, type Part, type Plan, type Pad } from './board';
import { footprint } from './footprints';
import type { Target } from './image-read';
import type { Camera } from './camera';
import type { Flow } from './route';
import { straightRuns, strokePaths } from './strokes';
import {
  bindRecipe,
  localRecipes,
  channelRecipes,
  bufferedBus,
  drivers,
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

/** Fit complete recipes and their routes before filling the rest of the board. */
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
  rules?: PartRules
): Assembly[] {
  const groups: Assembly[] = [];
  // The quarter turn that lays a part's length across the sheet, as the placer reads it.
  const across: 0 | 1 = Math.abs(cam.cb) >= Math.abs(cam.sb) ? 0 : 1;
  const accepts = partMix(set);
  const kept = partTypes(set.partsOff);
  if (!set.routing) return groups;
  const dark = (x: number, y: number) => {
    const i = Math.floor((cam.sx(x, y) - target.x0) / target.cell),
      j = Math.floor((cam.sy(x, y, 0) - target.y0) / target.cell);
    const k = j * target.W + i;
    return i >= 0 && j >= 0 && i < target.W && j < target.H && target.weight[k] > 0.3 && target.tone[k] < 0.94;
  };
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
      const shift = (f.h * set.heightScale * cam.ca) / cam.sa;
      // The footprint includes a clearance rim around the actual body and pads.
      const ix = Math.max(0, cx - 0.2),
        iy = Math.max(0, cy - 0.2);
      for (const z of [0, shift])
        for (const i of [-ix, 0, ix]) for (const j of [-iy, 0, iy]) if (!dark(px + i + z * cam.sb, py + j + z * cam.cb)) return false;
      sites.push({ ...s, x: px, y: py, rot: rr });
    }
    const corridors: Box[] = [];
    const connections = recipe.wires.map((w) => {
      const pts: number[] = [];
      for (let i = 0; i < w.pts.length; i += 2) pts.push(tx(w.pts[i], w.pts[i + 1]), ty(w.pts[i], w.pts[i + 1]));
      const h = w.bridge;
      const bridge: Wire['bridge'] = h ? [tx(h[0], h[1]), ty(h[0], h[1]), tx(h[2], h[3]), ty(h[2], h[3])] : undefined;
      return { ...w, pts, bridge };
    });
    for (const { pts, width } of connections)
      for (let j = 2; j < pts.length; j += 2) {
        const dx = pts[j] - pts[j - 2],
          dy = pts[j + 1] - pts[j - 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.8)),
          r = width / 2 + 0.55;
        for (let i = 0; i <= steps; i++) {
          const px = pts[j - 2] + (dx * i) / steps,
            py = pts[j - 1] + (dy * i) / steps;
          const box: Box = [px - r, py - r, px + r, py + r];
          if (!dark(px, py) || !free(...box)) return false;
          corridors.push(box);
        }
      }
    const first = parts.length;
    const placed = sites.map(put);
    for (const box of boxes) reserve(...box);
    for (const box of corridors) reserve(...box);
    groups.push(bindRecipe(recipe, connections, placed, pads, first, rot));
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
