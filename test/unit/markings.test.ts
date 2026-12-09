import { describe, expect, test } from 'vitest';
import { GULLS } from '@/footprints';
import { letterable } from '@/lettering';
import { boardYear, markingOf } from '@/markings';

/** Every package that carries a marking, as placement makes them. */
const PACKAGES: [string, number[]][] = [
  ...Object.values(GULLS).map((s): [string, number[]] => ['gull', [...s]]),
  ['qfn', [4, 0.9, 0.5, 4]], ['qfn', [7, 0.9, 0.5, 12]],
  ['bga', [27, 20, 2.4]], ['bga', [10, 8, 1.4]],
  ['dip', [8]], ['dip', [14]], ['dip', [40, 1]], ['zif', [40, 1]],
  ['sot', [3]], ['sot', [6]], ['sot223', []], ['dpak', []], ['to220', []], ['to220', [1]], ['to92', []],
];

describe('markings', () => {
  test('every package gets lines it can letter, with a date code no later than the board', () => {
    for (const board of [1, 2, 3, 6]) for (const [kind, size] of PACKAGES) for (let seed = 0; seed < 40; seed++) {
      const mk = markingOf({ kind, size, seed: seed * 7919 }, board);
      expect(mk, `${kind} ${size}`).not.toBeNull();
      for (const spellings of mk!.lines) {
        expect(spellings.length).toBeGreaterThan(0);
        for (const t of spellings) expect(letterable(t), t).toBe(true);
      }
      // Date codes stand on the lines after the part number, as YYWW on their own or after a letter or two.
      for (const code of mk!.lines.slice(1).flat().join(' ').match(/\b\d{4}(?=[A-Z]?\b)/g) ?? []) {
        const year = 2000 + Number(code.slice(0, 2)), week = Number(code.slice(2));
        if (week < 1 || week > 52 || year < 2010) continue;
        expect(year).toBeLessThanOrEqual(boardYear(board));
      }
    }
  });

  test('is the same for the same part, and like packages on a board mostly share a part number', () => {
    const soic = (seed: number, board = 1) => markingOf({ kind: 'gull', size: [...GULLS['SOIC-8']], seed }, board)!.lines[0][0];
    expect(soic(5)).toBe(soic(5));
    const names = new Set(Array.from({ length: 60 }, (_, i) => soic(i * 104729)));
    expect(names.size).toBeLessThanOrEqual(3);
    expect(new Set(Array.from({ length: 20 }, (_, b) => soic(5, b))).size).toBeGreaterThan(3);
  });

  test('a part with a seed of its own ignores the board seed', () => {
    const own = (board: number) => markingOf({ kind: 'bga', size: [27, 20, 2.4], seed: 4242, own: true }, board);
    expect(own(1)).toEqual(own(5));
  });

  test('bare dies, empty sockets and metal cans carry none', () => {
    expect(markingOf({ kind: 'bga', size: [17, 13, 1.9, 1], seed: 1 }, 1)).toBeNull();
    expect(markingOf({ kind: 'zif', size: [40, 0], seed: 1 }, 1)).toBeNull();
    expect(markingOf({ kind: 'to92', size: [1], seed: 1 }, 1)).toBeNull();
    expect(markingOf({ kind: 'chip', size: [1, 0.5, 0.35, 0], seed: 1 }, 1)).toBeNull();
  });
});
