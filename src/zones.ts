/**
 * Zoning: the board's plan, a grid of cells each given a functional block (bare board, pour,
 * routing, passives, logic, processor, power) whose ink matches the image's tone there, and
 * how full it should be within that block's range. Real boards are laid out in blocks, so the
 * plan is smoothed into areas no smaller than what each block needs to hold, and Likeness
 * says how far the image may break them up. See docs/board-rules.md.
 */
import { ZONES, type Plan } from './board';
import type { Camera } from './camera';
import type { Target } from './image-read';
import { blur } from './image-tone';
import { materials } from './materials';
import { MIX_KEYS, type MixKey, type Settings } from './settings';
import type { MaskField } from './image-masks';

/** Side of a plan cell, board mm: a multiple of the 1.27 mm grid, about 2.5 mm on paper. */
export function cellSize(zoom: number, blockSize = 1): number {
  return 1.27 * Math.max(1, Math.round((7.5 * Math.sqrt(blockSize)) / zoom / 1.27));
}

/** The least area of each zone, mm², below which a patch of it is merged into its neighbours: about what it needs to hold. */
const LEAST: Record<(typeof ZONES)[number], number> = {
  bare: 6,
  pour: 30,
  traces: 16,
  passives: 14,
  logic: 40,
  core: 220,
  power: 100,
};

/** A small cost for each zone, so that where the image doesn't decide, the simpler board wins. */
const PRIOR = [0, 0.04, 0.03, 0, 0.01, 0.12, 0.08];
/**
 * What the picture's structure says, beside its tone: clear oriented lines favour routing,
 * busy texture favours small parts (fine texture, several edges to a cell, the smallest),
 * broad even dark areas favour the big blocks, and broad even areas of any tone the pour.
 * Cost per zone from how busy a cell is (edges), how finely (`fine`) and how oriented
 * (coherence), all 0 to 1.
 */
function structureCost(l: number, busy: number, fine: number, coh: number, tone: number): number {
  switch (l) {
    case 1: return 0.6 * busy;
    case 2: return 0.35 - 1.1 * coh;
    case 3: return 0.3 * (1 - busy) - 0.3 * fine;
    case 4: return 0.25 * (1 - busy) - 0.1 + 0.15 * fine;
    // The big blocks want broad, even and dark areas: a board has only a few of them. A processor
    // takes the darkest, power the shades round them.
    case 5: return 0.9 * busy + 2 * Math.max(0, tone - 0.3) - 0.15;
    case 6: return 0.9 * busy + 2 * Math.max(0, tone - 0.33) + 1.5 * Math.max(0, 0.15 - tone) - 0.15;
    default: return 0;
  }
}

/**
 * How far into the shadows a block counts as reaching the darkest tone any block lays down, in
 * tone: where the picture is darker than every block can draw, none can match it, so each block
 * within this much of the darkest is let off the miss, the more so the blacker the picture, and
 * the picture's structure decides between them.
 */
const SHADOW = 0.25;

/** Share of a cell's points on an edge from which its texture starts to count as fine, and the further share over which it becomes wholly so. */
const FINE_FROM = 0.05, FINE_SPAN = 0.1;

/** The most of the pictured board each big block may take (processor, power), and in how many patches. */
const CAPS: [number, number][] = [[5, 0.15], [6, 0.12]];
const CAP_COUNT = 3;

/** How much a block asked for by a mask outweighs the picture, per unit of the mask's strength; a pin's twice as much. */
const ASK = 40;

/** How much a block's mix dial at its ends takes off or puts on its cost per cell, against the picture's tone and structure; less, by its square, between. */
const MIX = 0.45;
/** A mix dial at or below this leaves the block off the board, unless a mask or pin asks for it. */
const MIX_NONE = -0.99;
/** How far a full mix dial widens a big block's cap: its share of the board, and how many patches it may have. */
const MIX_CAP = 2, MIX_PATCHES = 3;

/**
 * Lay out the board's plan over its half sizes `hw`, `hh` to match the image. `masks` can ask
 * for blocks and set Likeness for parts of the board.
 */
export function planBoard(hw: number, hh: number, cam: Camera, target: Target, set: Pick<Settings, 'zoom' | 'likeness' | 'blockSize'> & Partial<Pick<Settings, MixKey>>, circuits = false, masks?: MaskField): Plan {
  const cell = cellSize(set.zoom, circuits ? set.blockSize * (1-0.75*set.likeness) ** 2 : set.blockSize);
  const W = Math.max(1, Math.ceil((hw * 2) / cell)), H = Math.max(1, Math.ceil((hh * 2) / cell));
  const x0 = -(W * cell) / 2, y0 = -(H * cell) / 2;
  const n = W * H;
  const tone = new Float32Array(n);
  const weight = new Float32Array(n);
  const busy = new Float32Array(n);
  const coh = new Float32Array(n);
  const fine = new Float32Array(n);
  // The image's tone over each cell, sampled where it lands on the sheet.
  const tAt = (sx: number, sy: number): number | null => {
    const cx = Math.floor((sx - target.x0) / target.cell), cy = Math.floor((sy - target.y0) / target.cell);
    if (cx < 0 || cy < 0 || cx >= target.W || cy >= target.H) return null;
    const i = cy * target.W + cx;
    return target.weight[i] < 0.5 ? null : i;
  };
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      let sum = 0, edges = 0, orient = 0, count = 0;
      for (let q = 0; q < 9; q++) {
        const x = x0 + (i + 0.17 + (q % 3) * 0.33) * cell, y = y0 + (j + 0.17 + Math.floor(q / 3) * 0.33) * cell;
        const t = tAt(cam.sx(x, y), cam.sy(x, y, 0));
        if (t === null) continue;
        sum += target.tone[t];
        edges += target.edge[t] > 0 ? 1 : 0;
        orient += target.coherence[t];
        count++;
      }
      // Edges counted on a finer grid, to tell fine texture (several edges to a cell) from a line or two.
      let crossed = 0, seen = 0;
      for (let q = 0; q < 25; q++) {
        const x = x0 + (i + 0.1 + (q % 5) * 0.2) * cell, y = y0 + (j + 0.1 + Math.floor(q / 5) * 0.2) * cell;
        const t = tAt(cam.sx(x, y), cam.sy(x, y, 0));
        if (t === null) continue;
        crossed += target.edge[t] > 0 ? 1 : 0;
        seen++;
      }
      const k = j * W + i;
      fine[k] = seen ? crossed / seen : 0;
      weight[k] = count / 9;
      tone[k] = count ? sum / count : 1;
      busy[k] = count ? edges / count : 0;
      coh[k] = count ? orient / count : 0;
    }
  // A light blur, so single cells of texture don't each pick a zone of their own.
  const smooth = tone.slice();
  blur(smooth, W, H, 0.7);
  blur(busy, W, H, 1.2);
  blur(coh, W, H, 1);
  blur(fine, W, H, 1.2);
  // Edges are thin: a cell a third crossed by them is already busy, and its texture fine where they
  // cross many of its points.
  for (let k = 0; k < n; k++) {
    busy[k] = Math.min(1, busy[k] * 3);
    fine[k] = Math.max(0, Math.min(1, (fine[k] - FINE_FROM) / FINE_SPAN));
  }

  const mats = materials(set.zoom, circuits);
  const L = ZONES.length;
  // The darkest tone any block lays down.
  let reach = 1;
  for (let l = 1; l < L; l++) reach = Math.min(reach, mats[ZONES[l]].dark);
  const data = new Float32Array(n * L);
  for (let k = 0; k < n; k++) {
    // In shadow darker than any block reaches, blocks near enough the darkest count as reaching it.
    const t = smooth[k] < reach ? reach + (SHADOW * (reach - smooth[k])) / Math.max(0.01, reach) : smooth[k];
    for (let l = 0; l < L; l++) {
      const m = mats[ZONES[l]];
      const off = t > m.light ? t - m.light : t < m.dark ? m.dark - t : 0;
      // Where there is no image the board is bare.
      data[k * L + l] = weight[k] > 0 ? weight[k] * ((off / 0.07) ** 2 + structureCost(l, busy[k], fine[k], coh[k], smooth[k])) + PRIOR[l] : l === 0 ? 0 : 1;
    }
  }
  // The block mix: each dial makes its block cheaper or dearer where the picture is, and at its
  // bottom leaves it off (below, once what masks and pins ask for is known).
  const mixed = MIX_KEYS.map((key) => !!masks?.varies(key) || (set[key] ?? 0) !== 0);
  const mixAt = (l: number, k: number) => (masks?.varies(MIX_KEYS[l]) ? masks.at(MIX_KEYS[l], x0 + ((k % W) + 0.5) * cell, y0 + (Math.floor(k / W) + 0.5) * cell) : set[MIX_KEYS[l]] ?? 0);
  for (let l = 0; l < L; l++) {
    if (!mixed[l]) continue;
    // Squared, keeping its sign: fine near the middle, where one block can tip a whole board.
    for (let k = 0; k < n; k++) {
      const v = Math.max(MIX_NONE, mixAt(l, k));
      if (weight[k] > 0) data[k * L + l] -= MIX * weight[k] * v * Math.abs(v);
    }
  }
  // Blocks asked for: later masks mix over earlier ones, and pins over masks.
  const asked = new Int8Array(n).fill(-1);
  if (masks?.zones.length) {
    const share = new Float32Array(L);
    for (let k = 0; k < n; k++) {
      const x = x0 + ((k % W) + 0.5) * cell, y = y0 + (Math.floor(k / W) + 0.5) * cell;
      share.fill(0);
      let pull = 0;
      for (const layer of masks.zones) {
        const w = masks.zoneAt(layer, x, y);
        if (w <= 0) continue;
        for (let l = 0; l < L; l++) share[l] *= 1 - w;
        share[layer.zone] += w;
        pull = pull * (1 - w) + w * (layer.firm ? 2 : 1);
      }
      let total = 0, top = 0;
      for (let l = 0; l < L; l++) {
        total += share[l];
        if (share[l] > share[top]) top = l;
      }
      if (total <= 0) continue;
      for (let l = 0; l < L; l++) data[k * L + l] += ASK * pull * (total - share[l]);
      if (share[top] >= 0.5) asked[k] = top;
    }
  }
  // Neighbours prefer the same zone: the less likeness, the more the board keeps to blocks.
  const likeness = new Float64Array(n).fill(set.likeness);
  if (masks?.varies('likeness')) for (let k = 0; k < n; k++) likeness[k] = masks.at('likeness', x0 + ((k % W) + 0.5) * cell, y0 + (Math.floor(k / W) + 0.5) * cell);
  const lambdas = Float64Array.from(likeness, (v) => 0.5 * (1.15 - v) * Math.sqrt(set.blockSize));
  const zone = new Uint8Array(n);
  const cost = new Float32Array(L);
  // Zones each cell may not take, as bits: blocks mixed out, where nothing asked for them.
  const barred = new Uint8Array(n);
  for (let l = 1; l < L; l++) {
    if (!mixed[l]) continue;
    for (let k = 0; k < n; k++) if (asked[k] !== l && mixAt(l, k) <= MIX_NONE) barred[k] |= 1 << l;
  }
  const open = (k: number, l: number) => !((barred[k] >> l) & 1);
  // Each cell's cheapest zone, then passes of iterated conditional modes.
  const settle = () => {
    for (let k = 0; k < n; k++) {
      let best = 0;
      for (let l = 1; l < L; l++) if (open(k, l) && data[k * L + l] < data[k * L + best]) best = l;
      zone[k] = best;
    }
    for (let pass = 0; pass < 8; pass++) {
      let changed = 0;
      for (let k = 0; k < n; k++) {
        const i = k % W, j = (k - i) / W;
        for (let l = 0; l < L; l++) cost[l] = open(k, l) ? data[k * L + l] : Infinity;
        const lambda = lambdas[k];
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
            const w = di && dj ? 0.6 : 1;
            const other = zone[jj * W + ii];
            for (let l = 0; l < L; l++) if (l !== other) cost[l] += lambda * w;
          }
        let best = zone[k];
        for (let l = 0; l < L; l++) if (cost[l] < cost[best] - 1e-6) best = l;
        if (best !== zone[k]) {
          zone[k] = best;
          changed++;
        }
      }
      if (!changed) break;
    }
  };
  settle();
  // A board has only a few big blocks. Where the picture would give one more of the board than its
  // share, its patches that suit it best keep it, the first whatever its size, and the rest take
  // the zone that suits them next best. Blocks asked for stay what was asked.
  let pictured = 0;
  for (let k = 0; k < n; k++) if (weight[k] > 0) pictured++;
  let capped = false;
  for (const [l, share] of CAPS) {
    // Mixed up, a big block may take more of the board, in more patches.
    let up = 0;
    if (mixed[l]) for (let k = 0; k < n; k++) up = Math.max(up, mixAt(l, k));
    const most = share * (1 + MIX_CAP * up), count = CAP_COUNT + Math.round(MIX_PATCHES * up);
    const found = patchesOf(zone, W, H, l).map((cells) => {
      let fit = 0;
      for (const k of cells) {
        let other = Infinity;
        for (let m = 0; m < L; m++) if (m !== l && data[k * L + m] < other) other = data[k * L + m];
        fit += other - data[k * L + l];
      }
      return { cells, fit: fit / cells.length };
    });
    found.sort((a, b) => b.fit - a.fit);
    let used = 0;
    for (const [i, p] of found.entries()) {
      used += p.cells.length;
      if (i === 0 || (i < count && used <= most * pictured)) continue;
      for (const k of p.cells) if (asked[k] !== l) barred[k] |= 1 << l;
      capped = true;
    }
  }
  if (capped) settle();
  mergeSmall(zone, W, H, cell, likeness, asked);

  const fill = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const m = mats[ZONES[zone[k]]];
    fill[k] = weight[k] > 0 ? Math.max(0, Math.min(1, (m.light - tone[k]) / Math.max(0.01, m.light - m.dark))) : 0;
  }
  const pour = new Float32Array(n);
  for (let k = 0; k < n; k++) pour[k] = pourFor(zone[k], fill[k]);
  return { x0, y0, cell, W, H, zone, asked: masks?.zones.length ? asked : undefined, fill, weight, tone, pour };
}

/** Fill from which the darker blocks are poured round their parts, as real power and processor blocks are. */
const POURED = 0.35;

/** The pour a cell starts with, before tuning: the pour blocks by their fill, the darker blocks where they're dark enough. */
export function pourFor(zone: number, fill: number): number {
  if (zone === 1) return 0.5 + 1.5 * fill;
  if (zone >= 4) return Math.max(0, (2 * (fill - POURED)) / (1 - POURED));
  return 0;
}

/** The connected patches of a zone, each as its cells. */
function patchesOf(zone: Uint8Array, W: number, H: number, of: number): number[][] {
  const seen = new Uint8Array(W * H);
  const out: number[][] = [];
  for (let k = 0; k < W * H; k++) {
    if (seen[k] || zone[k] !== of) continue;
    const cells = [k];
    seen[k] = 1;
    for (let h = 0; h < cells.length; h++) {
      const c = cells[h], i = c % W, j = (c - i) / W;
      for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
        const q = jj * W + ii;
        if (!seen[q] && zone[q] === of) {
          seen[q] = 1;
          cells.push(q);
        }
      }
    }
    out.push(cells);
  }
  return out;
}

/**
 * Merge patches smaller than their zone needs into the zone they border most, smallest first.
 * Likeness, per cell, lets the image keep smaller patches; a patch mostly asked for as it is
 * (`asked`, by masks and pins) stays whatever its size.
 */
function mergeSmall(zone: Uint8Array, W: number, H: number, cell: number, likeness: Float64Array, asked: Int8Array): void {
  const n = W * H;
  for (let pass = 0; pass < 3; pass++) {
    const seen = new Int32Array(n).fill(-1);
    const patches: { cells: number[]; zone: number }[] = [];
    for (let k = 0; k < n; k++) {
      if (seen[k] >= 0) continue;
      const id = patches.length;
      const cells = [k];
      seen[k] = id;
      for (let h = 0; h < cells.length; h++) {
        const c = cells[h], i = c % W, j = (c - i) / W;
        for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
          if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
          const q = jj * W + ii;
          if (seen[q] < 0 && zone[q] === zone[k]) {
            seen[q] = id;
            cells.push(q);
          }
        }
      }
      patches.push({ cells, zone: zone[k] });
    }
    const scale = (cells: number[]) => {
      let sum = 0, mine = 0, same = true;
      for (const c of cells) {
        sum += likeness[c];
        same &&= likeness[c] === likeness[cells[0]];
        if (asked[c] === zone[c]) mine++;
      }
      // An even likeness is used as it is, so a board without masks merges as it always has.
      return mine * 2 > cells.length ? 0 : 1.25 - (same ? likeness[cells[0]] : sum / cells.length) * 0.75;
    };
    const small = patches
      .map((p, id) => ({ ...p, id }))
      .filter((p) => p.cells.length * cell * cell < LEAST[ZONES[p.zone]] * scale(p.cells))
      .sort((a, b) => a.cells.length - b.cells.length);
    if (!small.length) return;
    for (const p of small) {
      const votes = new Map<number, number>();
      for (const c of p.cells) {
        const i = c % W, j = (c - i) / W;
        for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
          if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
          const z = zone[jj * W + ii];
          if (z !== p.zone) votes.set(z, (votes.get(z) ?? 0) + 1);
        }
      }
      let best = -1, most = 0;
      // Ties go to the zone nearest in tone, so a merged patch changes the drawing least.
      for (const [z, v] of votes) if (v > most || (v === most && Math.abs(z - p.zone) < Math.abs(best - p.zone))) [best, most] = [z, v];
      if (best >= 0) for (const c of p.cells) zone[c] = best;
    }
  }
}
