import type { Part } from './board';
import { hash } from './rng';
import type { Settings } from './settings';
import type { MaskField } from './image-masks';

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

const MIX = ['smallParts', 'mediumParts', 'largeParts'] as const;

/** Compare size weights against the most favoured class at each snapped site. `masks` can set the weights for parts of the board. */
export function partMix(set: Settings, masks?: MaskField) {
  const weights = MIX.map((k) => set[k]);
  const peak = Math.max(...weights);
  const local = masks && MIX.some((k) => masks.varies(k)) ? masks : undefined;
  if (!local && peak > 0 && weights.every((w) => w === peak)) return undefined;
  return (halfLength: number, halfWidth: number, x: number, y: number) => {
    const here = local ? MIX.map((k) => local.at(k, x, y)) : weights;
    const top = local ? Math.max(...here) : peak;
    const weight = here[sizeClass(halfLength, halfWidth)];
    return weight > 0 && weight > top * hash(Math.round(x * 100), Math.round(y * 100), set.seed, 6719);
  };
}
