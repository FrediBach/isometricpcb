import { describe, expect, test } from 'vitest';
import { makeMotif, MOTIFS, MOTIF_MESSAGE_MAX, MOTIF_VARIATIONS, motifMessage } from '@/art-library';
import { letterable } from '@/lettering';

test('every library entry has its own id, picker label and set of captions', () => {
  expect(new Set(MOTIFS.map((m) => m.id)).size).toBe(MOTIFS.length);
  expect(new Set(MOTIFS.map((m) => m.name)).size).toBe(MOTIFS.length);
  expect(new Set(MOTIFS.flatMap((m) => m.captions)).size).toBe(MOTIFS.length * MOTIF_VARIATIONS);
});

test('all variations fit in the picker with room for the stroke at the edges', () => {
  for (const { name, draw } of MOTIFS) {
    for (let v = 0; v < MOTIF_VARIATIONS; v++) {
      const icon = draw(v).flat();
      expect(icon.every((a, i) => Math.abs(a) <= (i % 2 ? 23 : 33)), `${name} ${v + 1}`).toBe(true);
    }
  }
});

describe.each(MOTIFS)('$name', ({ id }) => {
  const variations = Array.from({ length: MOTIF_VARIATIONS }, (_, v) => makeMotif(id, v));

  test('each variation changes both the picture and the caption, even after wrapping round', () => {
    // Use the same note so a different text width cannot count as a new icon.
    const icons = variations.map((_, i) => JSON.stringify(makeMotif(id, i, 'PCB').geometry.shapes[0]));
    expect(new Set(icons).size).toBe(MOTIF_VARIATIONS);
    expect(new Set(variations.map((m) => m.caption)).size).toBe(MOTIF_VARIATIONS);
    expect(makeMotif(id, MOTIF_VARIATIONS)).toEqual(variations[0]);
  });

  test('picture and lettering plot as single strokes centred together inside one unit', () => {
    for (const { caption, capHeight, geometry: { shapes, w, h } } of variations) {
      expect(letterable(caption)).toBe(true);
      expect(capHeight * 30).toBeGreaterThan(2);
      expect(Math.max(w, h)).toBeCloseTo(1, 8);
      expect(shapes).toHaveLength(2);
      for (const shape of shapes) {
        expect(shape.stroke).toBe('dark');
        expect(shape.fill).toBeNull();
        expect(shape.paths.length).toBeGreaterThan(0);
        expect(shape.paths.every((p) => p.length >= 4 && p.length % 2 === 0 && p.every(Number.isFinite))).toBe(true);
        expect(shape.closed).toHaveLength(shape.paths.length);
      }
      const pts = shapes.flatMap((s) => s.paths.flat());
      for (const [axis, side] of [w, h].entries()) {
        const vs = pts.filter((_, i) => i % 2 === axis);
        expect(Math.min(...vs) - shapes[0].width / 2).toBeCloseTo(-side / 2, 8);
        expect(Math.max(...vs) + shapes[0].width / 2).toBeCloseTo(side / 2, 8);
      }
    }
  });
});

test('the pen gets a whole note or the original caption', () => {
  expect(makeMotif('cat', 1, '  Château PCB  ').caption).toBe('Château PCB');
  expect(makeMotif('led', 2, 'STILL BLINKING?!').caption).toBe('STILL BLINKING?!');
  const automatic = makeMotif('cat', 1);
  for (const message of ['  ', 'ABC 💡']) expect(makeMotif('cat', 1, message)).toEqual(automatic);
  expect(motifMessage({})).toBe('');
  const long = makeMotif('led', 0, 'W'.repeat(100));
  expect(long.caption).toHaveLength(MOTIF_MESSAGE_MAX);
  expect(long.capHeight * 30).toBeGreaterThan(2);
});
