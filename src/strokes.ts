/** Printable centrelines of connected image strokes, on the component placement grid. */
export function strokePaths(hw: number, hh: number, step: number, ink: (x: number, y: number) => boolean): number[][] {
  const sx = Math.floor(hw / step),
    sy = Math.floor(hh / step);
  const W = sx * 2 + 3,
    H = sy * 2 + 3;
  const mask = new Uint8Array(W * H);
  const point = (k: number) => [((k % W) - sx - 1) * step, (Math.floor(k / W) - sy - 1) * step];
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) mask[j * W + i] = Number(ink((i - sx - 1) * step, (j - sy - 1) * step));

  // Zhang–Suen thinning preserves holes and junctions as successive boundary pixels peel off.
  const delta = [W, W + 1, 1, 1 - W, -W, -W - 1, -1, W - 1];
  const boundary = [];
  for (let k = W; k < mask.length - W; k++) if (mask[k]) boundary.push(k);
  for (let layer = 0; layer < 32; layer++) {
    let changed = false;
    for (let phase = 0; phase < 2; phase++) {
      const remove = [];
      for (const k of boundary) {
        if (!mask[k]) continue;
        let neighbours = 0,
          runs = 0;
        for (let i = 0; i < 8; i++) {
          const on = mask[k + delta[i]];
          neighbours += on;
          if (on && !mask[k + delta[(i + 7) % 8]]) runs++;
        }
        if (neighbours < 2 || neighbours > 6 || runs !== 1) continue;
        const n = mask[k + W],
          e = mask[k + 1],
          s = mask[k - W],
          w = mask[k - 1];
        if (phase ? n * e * w || n * s * w : n * e * s || e * s * w) continue;
        remove.push(k);
      }
      if (remove.length) changed = true;
      for (const k of remove) mask[k] = 0;
    }
    if (!changed) break;
  }
  const adjacent = (k: number) =>
    delta.map((d, i) => (mask[k + d] && (!(i % 2) || (!mask[k + delta[i - 1]] && !mask[k + delta[(i + 1) % 8]])) ? k + d : -1)).filter((i) => i >= 0);
  const seen = new Set<number>();
  const result: number[][] = [];
  for (const junctions of [true, false])
    for (const k of boundary) {
      if (!mask[k]) continue;
      const ends = adjacent(k);
      if ((ends.length !== 2) !== junctions) continue;
      for (const n of ends) {
        let last = k,
          next = n;
        const pts = point(k);
        while (true) {
          const edge = Math.min(last, next) * 8 + delta.indexOf(Math.abs(next - last));
          if (seen.has(edge)) break;
          seen.add(edge);
          pts.push(...point(next));
          const options = adjacent(next);
          if (options.length !== 2 || next === k) break;
          const after = options[0] === last ? options[1] : options[0];
          last = next;
          next = after;
        }
        if (pts.length >= 8) result.push(pts);
      }
    }
  return result.sort((a, b) => b.length - a.length);
}

/** Straight octilinear strips in open picture cells, longest first on a two-cell lane pitch. */
export function straightRuns(nx: number, ny: number, pathStep: number, minLength: number, open: (x: number, y: number) => boolean) {
  const runs: { x: number; y: number; dx: number; dy: number; steps: number; length: number }[] = [];
  for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
    const scan = (i: number, j: number) => {
      let steps = 0;
      const dx = di * pathStep, dy = dj * pathStep;
      const finish = () => {
        const length = (steps - 1) * Math.hypot(dx, dy);
        if (length >= minLength) runs.push({ x: (i - steps * di) * pathStep, y: (j - steps * dj) * pathStep, dx, dy, steps, length });
        steps = 0;
      };
      while (Math.abs(i) <= nx && Math.abs(j) <= ny) {
        const x = i * pathStep, y = j * pathStep;
        if (open(x, y)) steps++;
        else finish();
        i += di;
        j += dj;
      }
      finish();
    };
    if (dj) for (let i = -nx; i <= nx; i += 2) scan(i, -ny);
    if (di) for (let j = -ny + (dj ? 1 : 0); j <= ny; j += 2) scan(-di * nx, j);
  }
  return runs.sort((a, b) => b.length - a.length);
}
