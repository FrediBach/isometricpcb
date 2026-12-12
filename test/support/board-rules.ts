/**
 * The rules every board laid out from a picture keeps, whatever the picture: the plausibility
 * that makes it look like a board that could be made. See docs/board-rules.md. The cases are split
 * between layout.test.ts and layout-steered.test.ts so that their layouts run side by side.
 */
import { describe, expect, test } from 'vitest';
import type { Board } from '@/board';
import { footprint } from '@/footprints';
import type { Picture } from '@/picture';
import { boardScene } from '@/scene';
import { DEFAULT_SETTINGS, REFERENCE_SETTINGS, type Settings } from '@/settings';
import { cross } from './segments';

/** A case's name, its picture and the settings that differ from the reference. */
export type LayoutCase = [string, () => Picture, Partial<Settings>];

/** The reference settings for a picture, with changes. */
export const set = (pic: { id: string; name: string }, more: Partial<Settings> = {}): Settings => ({ ...structuredClone(REFERENCE_SETTINGS), image: pic.id, imageName: pic.name, ...more });

/** The app's own defaults, so a new drawing keeps the rules too. */
const { image: _image, imageName: _imageName, ...app } = DEFAULT_SETTINGS;
export const APP: Partial<Settings> = app;

/** Lay out each case's board and check it keeps every rule. */
export function boardRules(cases: LayoutCase[]): void {
  describe.each(cases)('%s', (_name, picture, more) => {
    const pic = picture();
    const s = set(pic, more);
    const board: Board = boardScene(pic, s).board;
    // Every deck of a stack keeps every rule on its own board, in its own frame.
    const boards: Board[] = [board, ...(board.decks ?? []).map((d) => d.board)];

    test('has parts, pads, traces and vias', () => {
      expect(board.parts.length).toBeGreaterThan(3);
      expect(board.traces.length).toBeGreaterThan(3);
      expect(board.vias.length).toBeGreaterThan(3);
    });

    test('parts are turned by quarter turns and their courtyards never overlap', () => {
      for (const b of boards) {
        const p = b.parts;
        for (let i = 0; i < p.length; i++) {
          expect([0, 1, 2, 3]).toContain(p[i].rot);
          for (let j = i + 1; j < p.length; j++) {
            const overlap = Math.abs(p[i].x - p[j].x) < p[i].cx + p[j].cx - 0.01 && Math.abs(p[i].y - p[j].y) < p[i].cy + p[j].cy - 0.01;
            expect(overlap, `${p[i].ref} and ${p[j].ref}`).toBe(false);
          }
        }
      }
    });

    test('parts stay on the board, but connectors, which stand out over its edge by a little', () => {
      for (const b of boards) {
        for (const p of b.parts) {
          // A deck's castellations and card fingers run to its edge.
          const over = p.face ? 3.01 : p.kind === 'castle-top' || p.kind === 'card-fingers' ? 0.7 : -0.79;
          expect(Math.abs(p.x) + p.cx, p.ref).toBeLessThanOrEqual(b.hw + over);
          expect(Math.abs(p.y) + p.cy, p.ref).toBeLessThanOrEqual(b.hh + over);
        }
      }
    });

    test('connectors face out over the edge they stand on', () => {
      for (const b of boards) {
        for (const p of b.parts.filter((q) => q.face)) {
          const [fx, fy] = p.face!;
          const reach = fx ? b.hw - Math.abs(p.x) : b.hh - Math.abs(p.y);
          expect(reach).toBeLessThan(fx ? p.cx + 1 : p.cy + 1);
          expect(Math.sign(fx ? p.x : p.y)).toBe(Math.sign(fx || fy));
        }
      }
    });

    test('designators are unique and carry their kind of part', () => {
      for (const b of boards) {
        const refs = b.parts.map((p) => p.ref);
        expect(new Set(refs).size).toBe(refs.length);
        for (const p of b.parts) expect(p.ref).toMatch(new RegExp(`^${footprint(p.kind, p.size).prefix}\\d+$`));
      }
    });

    test('traces run at multiples of 45° but where they leave a pad or curve, stay on the board and never cross', () => {
      for (const b of boards) {
        const segs: { net: number; s: number[] }[] = [];
        for (const t of b.traces) {
          const n = t.pts.length / 2;
          for (let i = 1; i < n; i++) {
            const s = [t.pts[i * 2 - 2], t.pts[i * 2 - 1], t.pts[i * 2], t.pts[i * 2 + 1]];
            expect(Math.abs(s[2]) <= b.hw && Math.abs(s[3]) <= b.hh).toBe(true);
            // The first and last steps run into a pad's centre, off the grid.
            if (i === 1 || i === n - 1) continue;
            segs.push({ net: t.net, s });
            if (more.traceCorners === 'curved') continue;
            const a = Math.atan2(s[3] - s[1], s[2] - s[0]) / (Math.PI / 4);
            expect(Math.abs(a - Math.round(a))).toBeLessThan(1e-6);
          }
        }
        // Two traces of different nets never cross; checked on a sample to keep this quick.
        const sample = segs.filter((_, i) => i % Math.max(1, Math.floor(segs.length / 600)) === 0);
        for (let i = 0; i < sample.length; i++)
          for (let j = i + 1; j < sample.length; j++)
            if (sample[i].net !== sample[j].net) expect(cross(sample[i].s, sample[j].s)).toBe(false);
      }
    });

    test('vias keep clear of each other', () => {
      for (const b of boards) {
        const v = b.vias;
        for (let i = 0; i < v.length; i++)
          for (let j = i + 1; j < v.length; j++) expect(Math.hypot(v[i].x - v[j].x, v[i].y - v[j].y)).toBeGreaterThan((v[i].d + v[j].d) / 2);
      }
    });

    // Two more layouts: seconds each when every test file runs at once.
    test('the same settings lay out the same board, and another seed another', () => {
      const again = boardScene(pic, { ...s, seed: s.seed + 1 }).board;
      const back = boardScene(pic, { ...s }).board;
      const key = (b: Board) => JSON.stringify([b, ...(b.decks ?? []).map((d) => d.board)].map((q) => q.parts.map((p) => [p.kind, p.x, p.y, p.rot])));
      expect(key(back)).toBe(key(board));
      expect(key(again)).not.toBe(key(board));
    }, 30_000);
  });
}
