import { afterEach, expect, test, vi } from 'vitest';
import { PARTS } from '@/part-rules';
import * as styles from '@/package-style';
import { KINDS, packageCases } from '../../lab/package-cases';
import { specimen } from '../../lab/packages';

afterEach(() => vi.restoreAllMocks());

test('part seeds reach all three package constructions', () => {
  expect(new Set(Array.from({ length: 100 }, (_, seed) => styles.packageStyle(seed)))).toEqual(new Set([0, 1, 2]));
});

test('the visual fixtures cover every kind in the component catalogue', () => {
  expect(new Set(KINDS.map(([kind]) => kind))).toEqual(new Set(Object.values(PARTS).flat().map(p => p.kind)));
});

test.each(packageCases())('$kind $size has three distinct plotted constructions on the same footprint', ({ kind, size, sink }) => {
  const choice = vi.spyOn(styles, 'packageStyle');
  const view = { zoom: 6, detail: 1, penWidth: 0.35 };
  // Keep position, stamping, switch positions and every other seeded decision identical.
  const drawings = [0, 1, 2].map(style => {
    choice.mockReturnValue(style);
    return specimen(kind, size, 42, view, sink);
  });
  expect(new Set(drawings).size).toBe(3);
});
