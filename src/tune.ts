/**
 * Tuning: the board drawn, its tone measured over each plan cell as seen from across the room,
 * and each cell's fill moved towards the image where the drawing came out too light or too
 * dark. The zones' calibrated tones say what a block lays down on average; this corrects for
 * what it lays down where it stands, beside its neighbours. Likeness sets how hard it pulls.
 */
import type { Plan } from './board';
import { TARGET_CELL, type Target } from './image-read';
import { blur, coverage, inked, oklab } from './image-tone';
import type { Camera } from './camera';
import type { Settings } from './settings';
import type { MaskField } from './image-masks';

/** Blur the drawing is measured at, mm on paper: about what likeness scores at across the room. */
const SQUINT = 2.5;

/** The drawing's tone over the target's grid, 0 the darkest a board gets, 1 paper. */
export function drawnTone(pens: number[][][], t: Target, set: Settings): Float32Array {
  const cov = coverage(pens, { x0: t.x0, y0: t.y0, cell: TARGET_CELL, W: t.W, H: t.H }, set.penWidth, set.mono);
  const rgb = inked(cov, { ...set, customBackground: false, mono: false, pens: set.pens });
  const out = new Float32Array(t.W * t.H);
  const lab = [0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    oklab(rgb[0][i], rgb[1][i], rgb[2][i], lab);
    out[i] = (lab[0] - t.dark) / (t.paper - t.dark);
  }
  blur(out, t.W, t.H, SQUINT / t.cell);
  return out;
}

/** The picture's tone over the target's grid, paper where there is none, blurred as `drawnTone` blurs the drawing. */
export function wantedTone(t: Target): Float32Array {
  const want = Float32Array.from(t.tone, (v, i) => (t.weight[i] > 0 ? v : 1));
  blur(want, t.W, t.H, SQUINT / t.cell);
  return want;
}

/** About how much tone a cell loses per unit of pour density, from the copper pen's coverage. */
const POUR_TONE = 0.45;

/**
 * Move each cell's pour by how far the drawing missed the image there: closer hatching where
 * it came out too light, sparser where too dark. Parts stay where they are, so the board
 * converges without jumping. Returns the mean miss before the move, in tone.
 */
export function retune(plan: Plan, cam: Camera, t: Target, drawn: Float32Array, set: Settings, masks?: MaskField): number {
  const want = wantedTone(t);
  const local = masks?.varies('likeness') ? masks : undefined;
  let miss = 0, count = 0;
  for (let k = 0; k < plan.W * plan.H; k++) {
    if (plan.weight[k] <= 0) continue;
    const x = plan.x0 + ((k % plan.W) + 0.5) * plan.cell, y = plan.y0 + (Math.floor(k / plan.W) + 0.5) * plan.cell;
    const sx = cam.sx(x, y), sy = cam.sy(x, y, 0);
    const i = Math.floor((sx - t.x0) / t.cell), j = Math.floor((sy - t.y0) / t.cell);
    if (i < 0 || j < 0 || i >= t.W || j >= t.H) continue;
    const g = j * t.W + i;
    const off = drawn[g] - want[g];
    const gain = 0.4 + 0.6 * (local ? local.at('likeness', x, y) : set.likeness);
    miss += Math.abs(off);
    count++;
    plan.pour[k] = Math.max(0, Math.min(2, plan.pour[k] + (gain * off) / POUR_TONE));
  }
  // Cells corrected one by one would come out patchy: even the pour out within each zone.
  smoothWithin(plan);
  return count ? miss / count : 0;
}

/** Blur each cell's pour with its neighbours of the same zone. */
function smoothWithin(plan: Plan): void {
  const { W, H } = plan;
  const next = plan.pour.slice();
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      let sum = plan.pour[k] * 2, n = 2;
      for (const [ii, jj] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
        const q = jj * W + ii;
        if (plan.zone[q] !== plan.zone[k]) continue;
        sum += plan.pour[q];
        n++;
      }
      next[k] = sum / n;
    }
  plan.pour.set(next);
}
