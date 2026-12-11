import { hash } from './rng';

/** One of three constructions of the same footprint, fixed by the part's own seed. */
export function packageStyle(seed: number): number {
  return Math.floor(hash(seed, 9461) * 3);
}
