import type { Part } from './board';
import { hash } from './rng';
import type { Settings } from './settings';

/** Size classes use the longer side of the complete footprint, including its pads. */
export function sizeClass(halfLength: number, halfWidth: number): 0 | 1 | 2 {
  const span = 2 * Math.max(halfLength, halfWidth);
  return span < 4 ? 0 : span < 9 ? 1 : 2;
}

/** Count every footprint once, including the companions of connected assemblies. */
export function partCounts(parts: Part[]): [number, number, number] {
  const counts: [number, number, number] = [0, 0, 0];
  for (const part of parts) counts[sizeClass(part.cx, part.cy)]++;
  return counts;
}

/** Compare size weights against the most favoured class at each snapped site. */
export function partMix(set: Settings) {
  const weights = [set.smallParts, set.mediumParts, set.largeParts];
  const peak = Math.max(...weights);
  if (peak > 0 && weights.every((w) => w === peak)) return undefined;
  return (halfLength: number, halfWidth: number, x: number, y: number) => {
    const weight = weights[sizeClass(halfLength, halfWidth)];
    return weight > 0 && weight > peak * hash(Math.round(x * 100), Math.round(y * 100), set.seed, 6719);
  };
}
