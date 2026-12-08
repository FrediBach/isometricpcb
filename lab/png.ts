/**
 * Plotted strokes painted at true pen width into a PNG, for looking at drawings outside the
 * browser: the whole sheet, or a close-up of part of it.
 */
import { PNG } from 'pngjs';
import { hexToLinear, toGamma } from '@/image-tone';

/** Paint pens of strokes (sheet mm) in their colours onto white, `ppm` pixels per mm, over the window [x0, y0, x1, y1]. */
export function paint(pens: number[][][], colours: readonly string[], nib: number, ppm: number, win: readonly [number, number, number, number]): Buffer {
  const [x0, y0, x1, y1] = win;
  const W = Math.max(1, Math.round((x1 - x0) * ppm)), H = Math.max(1, Math.round((y1 - y0) * ppm));
  const rgb = [new Float32Array(W * H).fill(1), new Float32Array(W * H).fill(1), new Float32Array(W * H).fill(1)];
  const r = Math.max(0.5, (nib * ppm) / 2);
  pens.forEach((lines, k) => {
    const ink = hexToLinear(colours[k] ?? '#000000');
    // Each pen's coverage first, so a pen's own strokes don't darken where they cross.
    const cov = new Float32Array(W * H);
    const stamp = (cx: number, cy: number) => {
      const i0 = Math.max(0, Math.floor(cx - r - 1)), i1 = Math.min(W - 1, Math.ceil(cx + r + 1));
      const j0 = Math.max(0, Math.floor(cy - r - 1)), j1 = Math.min(H - 1, Math.ceil(cy + r + 1));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy);
          const a = Math.max(0, Math.min(1, r + 0.5 - d));
          if (a > cov[j * W + i]) cov[j * W + i] = a;
        }
    };
    for (const l of lines) {
      for (let i = 2; i < l.length; i += 2) {
        const ax = (l[i - 2] - x0) * ppm, ay = (l[i - 1] - y0) * ppm, bx = (l[i] - x0) * ppm, by = (l[i + 1] - y0) * ppm;
        if (Math.max(ax, bx) < -r || Math.min(ax, bx) > W + r || Math.max(ay, by) < -r || Math.min(ay, by) > H + r) continue;
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
        for (let s = 0; s <= n; s++) stamp(ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n);
      }
    }
    for (let i = 0; i < W * H; i++) {
      const c = cov[i];
      if (!c) continue;
      for (let ch = 0; ch < 3; ch++) rgb[ch][i] *= 1 - c + c * ink[ch];
    }
  });
  const png = new PNG({ width: W, height: H });
  for (let i = 0; i < W * H; i++) {
    for (let ch = 0; ch < 3; ch++) png.data[i * 4 + ch] = Math.round(toGamma(rgb[ch][i]) * 255);
    png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png);
}
