/**
 * The block mix and the Layout style controls: Alignment, Repetition, Spacing, Technology
 * grouping, Sub-circuits, Placement care, Connectors and Size follows tone. Each keeps the board
 * rules at its ends, and does what it says. The rules are in test/support/board-rules.ts. See
 * docs/board-rules.md.
 */
import { describe, expect, test } from 'vitest';
import { CORE, POWER, TRACES, type Board } from '@/board';
import { newMask } from '@/image-masks';
import { boardScene } from '@/scene';
import type { Settings } from '@/settings';
import { fixturePicture, PICTURES } from '../support/pictures';
import { APP, boardRules, set, type LayoutCase } from '../support/board-rules';

const astronaut = () => fixturePicture('astronaut');

const CASES: LayoutCase[] = [
  ['astronaut, more processor and power, no routing', astronaut, { mixCore: 1, mixPower: 1, mixTraces: -1 }],
  ['astronaut, tidy, tight, grouped through-hole', astronaut, { alignment: -1, spacing: 0.7, era: 0.5, techGroups: 1 }],
  ['astronaut, following the picture, airy, repeating, app defaults', astronaut, { ...APP, alignment: 1, spacing: 1.5, repetition: 1, sizeTone: 1 }],
  ['landscape, many connectors on two edges', PICTURES.landscape, { connectors: 2, connectorEdges: ['near', 'left'] }],
  ['stripes, connectors inside a board past the edge', PICTURES.stripes, { boardEdge: false, connectors: 2 }],
  ['astronaut, sub-circuits and placement care, app defaults', astronaut, { ...APP, subCircuits: 1, care: 1 }],
  ['landscape, sub-circuits on the edges, part through-hole, careful', PICTURES.landscape, { subCircuits: 1, care: 1, era: 0.5, connectors: 2 }],
];

boardRules(CASES);

const board = (more: Partial<Settings>, pic = astronaut()): Board => boardScene(pic, set(pic, more)).board;
const count = (b: Board, zone: number) => b.plan.zone.filter((z) => z === zone).length;
/** Layouts are slow: each test lays out several boards. */
const SLOW = 120_000;
const CONNECTORS = new Set(['usbc', 'usba', 'rj45', 'jack', 'terminal', 'sdslot', 'jst', 'ffc', 'tact-ra']);

describe('block mix', () => {
  test('a block mixed up takes more of the plan, and one mixed out none', () => {
    const plain = board({});
    const more = board({ mixPower: 1 });
    expect(count(more, POWER)).toBeGreaterThan(count(plain, POWER));
    const none = board({ mixTraces: -1, mixCore: -1 });
    expect(count(none, TRACES)).toBe(0);
    expect(count(none, CORE)).toBe(0);
  }, SLOW);

  test('a mask mixes a block out only where it lies', () => {
    const pic = astronaut();
    const mask = { ...newMask('rect', [], pic.w, pic.h), pts: [0.25, 0.5, 0.25, 0.5], feather: 0, values: { mixTraces: -1 } };
    const b = board({ imageMasks: [mask] }, pic);
    // The left half has no routing; the right half keeps what the picture gives it.
    let left = 0, right = 0;
    b.plan.zone.forEach((z, k) => {
      if (z !== TRACES) return;
      if ((k % b.plan.W) < b.plan.W * 0.45) left++;
      else if ((k % b.plan.W) > b.plan.W * 0.55) right++;
    });
    expect(left).toBe(0);
    expect(right).toBeGreaterThan(0);
  }, SLOW);
});

describe('layout style', () => {
  test('tidy alignment turns the passives one way', () => {
    const passives = (b: Board) => b.parts.filter((p) => p.kind === 'chip');
    const share = (b: Board) => {
      const across = passives(b).filter((p) => p.rot % 2 === 1).length / passives(b).length;
      return Math.max(across, 1 - across);
    };
    expect(share(board({ alignment: -1 }))).toBeGreaterThan(0.85);
    expect(share(board({ alignment: -1 }))).toBeGreaterThan(share(board({})));
  }, SLOW);

  test('spacing leaves more room between parts', () => {
    // The mean gap from each part's courtyard to its nearest neighbour's.
    const gap = (b: Board) => {
      let sum = 0;
      for (const p of b.parts) {
        let best = Infinity;
        for (const q of b.parts) if (q !== p) best = Math.min(best, Math.max(Math.abs(p.x - q.x) - p.cx - q.cx, Math.abs(p.y - q.y) - p.cy - q.cy));
        sum += best;
      }
      return sum / b.parts.length;
    };
    expect(gap(board({ spacing: 1.5 }))).toBeGreaterThan(gap(board({ spacing: 0.7 })) * 1.3);
  }, SLOW);

  test('connectors stay off the edges left out, and off the board at none', () => {
    const pic = PICTURES.landscape();
    const edged = (b: Board) => b.parts.filter((p) => p.face);
    expect(edged(board({ connectors: 0 }, pic))).toHaveLength(0);
    expect(edged(board({ connectorEdges: [] }, pic))).toHaveLength(0);
    const many = board({ connectors: 2 }, pic);
    expect(edged(many).length).toBeGreaterThan(edged(board({}, pic)).length);
  }, SLOW);

  test('a board past the edge carries connectors inside it', () => {
    const pic = PICTURES.landscape();
    const inside = (b: Board) => b.parts.filter((p) => CONNECTORS.has(p.kind) || (p.kind === 'header' && p.size[1] === 2)).length;
    expect(inside(board({ boardEdge: false, connectors: 0 }, pic))).toBeLessThan(inside(board({ boardEdge: false, connectors: 2 }, pic)));
  }, SLOW);
});

/** The sub-circuits placed as units, by kind. */
const UNITS = new Set(['op-amp channel', 'op-amp pair', 'indicators', 'USB input', 'socket input']);
const units = (b: Board) => (b.assemblies ?? []).filter((g) => UNITS.has(g.kind));

describe('sub-circuits and placement care', () => {
  test('sub-circuits are placed as wired units, and none at 0', () => {
    const b = board({ subCircuits: 1, connectors: 2 });
    const kinds = new Set(units(b).map((g) => g.kind));
    for (const k of ['indicators', 'USB input']) expect(kinds, k).toContain(k);
    expect(kinds.has('op-amp channel') || kinds.has('op-amp pair')).toBe(true);
    for (const g of units(b)) {
      // Every connection joins two of the unit's own parts, and the router lays it as it was reserved.
      const own = new Set(g.parts.flatMap((i) => b.parts[i].pads));
      for (const c of g.connections) {
        expect(own.has(c.from) && own.has(c.to)).toBe(true);
        expect(b.traces.some((t) => t.pts.length === c.pts.length && t.pts.every((v, i) => v === c.pts[i]))).toBe(true);
      }
    }
    // A USB socket comes with its protection, facing out over the edge.
    const usb = units(b).find((g) => g.kind === 'USB input')!;
    expect(b.parts[usb.parts[0]].kind).toBe('usbc');
    expect(b.parts[usb.parts[0]].face).toBeDefined();
    expect(units(board({}))).toHaveLength(0);
  }, SLOW);

  test('placement care hides less behind raised bodies, and at 0 lays out as before', () => {
    const pic = astronaut();
    const s = set(pic);
    // The area of lower parts that taller parts' bodies cover on the sheet.
    const hidden = (b: Board) => {
      const lift = 1 / Math.tan((s.tilt * Math.PI) / 180), sb = Math.sin((s.bearing * Math.PI) / 180), cb = Math.cos((s.bearing * Math.PI) / 180);
      let sum = 0;
      for (const p of b.parts) {
        const z = p.h * s.heightScale * lift;
        const l = p.x - p.cx + Math.min(0, z * sb), r = p.x + p.cx + Math.max(0, z * sb), d = p.y - p.cy + Math.min(0, z * cb), t = p.y + p.cy + Math.max(0, z * cb);
        for (const q of b.parts)
          if (q.h < p.h) sum += Math.max(0, Math.min(r, q.x + q.cx) - Math.max(l, q.x - q.cx)) * Math.max(0, Math.min(t, q.y + q.cy) - Math.max(d, q.y - q.cy));
      }
      return sum;
    };
    const plain = board({}, pic);
    expect(hidden(board({ care: 1 }, pic))).toBeLessThan(hidden(plain));
    const key = (b: Board) => JSON.stringify(b.parts.map((p) => [p.kind, p.x, p.y, p.rot]));
    expect(key(board({ care: 0, subCircuits: 0 }, pic))).toBe(key(plain));
  }, SLOW);
});
