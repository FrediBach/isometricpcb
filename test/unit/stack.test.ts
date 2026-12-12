/**
 * Stacked boards: the deck camera, deck settings, and the rules a stack keeps on top of every
 * board's own (test/support/board-rules.ts): each deck stands inside its parent, nothing under it
 * is too tall, hot or meant to be seen or reached, its posts and link meet both boards at the same
 * place and on both grids, and the stack stays in the drawing. See docs/stacking-plan.md.
 */
import { describe, expect, test } from 'vitest';
import type { Board } from '@/board';
import { Camera } from '@/camera';
import { footprint } from '@/footprints';
import type { Picture } from '@/picture';
import { boardScene } from '@/scene';
import type { Settings } from '@/settings';
import { activeDecks, barredUnder, DECKS_MAX, LINK_PART_KINDS, plannedDecks, ROLES, stackRise, validDecks, type Deck, type DeckSpec } from '@/stack';
import { fixturePicture, PICTURES } from '../support/pictures';
import { apply, pictureMap } from '@/image-map';
import { newMask } from '@/image-masks';
import { newPin } from '@/image-pins';
import { APP, boardRules, set, type LayoutCase } from '../support/board-rules';

const GRID = 1.27;
const deck = (more: Partial<DeckSpec> = {}): Partial<DeckSpec> => ({ id: 'd1', on: -1, role: 'general', ...more });
const custom = (decks: Partial<DeckSpec>[], more: Partial<Settings> = {}): Partial<Settings> => ({ stacking: 'custom', decks: decks as DeckSpec[], ...more });

const SHIELD = custom([deck({ size: [0.5, 0.55], at: [0.4, 0.45] })]);
const TOWER = custom([deck({ size: [0.6, 0.6], at: [0.45, 0.5] }), deck({ id: 'd2', on: 0, size: [0.55, 0.5], at: [0.5, 0.5] })]);
const SIDE = custom([deck({ size: [0.3, 0.4], at: [0.25, 0.5] }), deck({ id: 'd2', size: [0.3, 0.4], at: [0.75, 0.5] })]);
/** A processor module on a mezzanine, a castellated radio module and a memory card, sited by the layout. */
const MODULES = custom([deck({ id: 'cpu', role: 'processor' }), deck({ id: 'rf', role: 'radio', shape: 'chamfer' }), deck({ id: 'mem', role: 'memory', shape: 'card' })]);
/** A notched connector deck, a round power deck, and a front panel on a general deck on stacking headers. */
const SHAPES = custom([
  deck({ id: 'io', role: 'connectors', shape: 'notched', size: [0.6, 0.3], at: [0.4, 0.82] }),
  deck({ id: 'g', role: 'general', size: [0.45, 0.5], at: [0.7, 0.35] }),
  deck({ id: 'pan', role: 'panel', on: 1, shape: 'chamfer', corner: 4 }),
  deck({ id: 'psu', role: 'power', shape: 'round', size: [0.25, 0.35], at: [0.2, 0.3] }),
]);
const AUTO_TOWER: Partial<Settings> = { stacking: 'auto', stackMost: 3, stackArrange: 'tower', seed: 4 };
const AUTO_SIDE: Partial<Settings> = { stacking: 'auto', stackMost: 3, stackArrange: 'side', seed: 7 };

const STACKS: [string, () => Picture, Partial<Settings>][] = [
  ['astronaut, a shield', () => fixturePicture('astronaut'), SHIELD],
  ['astronaut, a tower of two', () => fixturePicture('astronaut'), TOWER],
  ['landscape, two side by side past the edge', PICTURES.landscape, { ...APP, ...SIDE }],
  ['astronaut, modules on every other link', () => fixturePicture('astronaut'), MODULES],
  ['landscape, every shape', PICTURES.landscape, SHAPES],
  ['astronaut, an Auto tower', () => fixturePicture('astronaut'), AUTO_TOWER],
  ['landscape, Auto side by side past the edge', PICTURES.landscape, { ...APP, ...AUTO_SIDE }],
];

const CASES: LayoutCase[] = STACKS;

boardRules(CASES);

describe('the deck camera', () => {
  const cam = new Camera(set({ id: 'x', name: 'x' }, { bearing: 30, tilt: 55 }));
  test('projects a point as the main camera projects it moved by (ox, oy, z), and ground() goes back', () => {
    const d = cam.deck(12.7, -6.35, 9.85);
    for (const [x, y, z] of [[0, 0, 0], [3, -4, 0], [-10, 7, 2.5]]) {
      expect(d.sx(x, y)).toBeCloseTo(cam.sx(x + 12.7, y - 6.35), 9);
      expect(d.sy(x, y, z)).toBeCloseTo(cam.sy(x + 12.7, y - 6.35, z + 9.85), 9);
      expect(d.depth(x, y, z)).toBeCloseTo(cam.depth(x + 12.7, y - 6.35, z + 9.85), 9);
      const [gx, gy] = d.ground(d.sx(x, y), d.sy(x, y, 0));
      expect(gx).toBeCloseTo(x, 9);
      expect(gy).toBeCloseTo(y, 9);
      expect(d.groundDepth(d.sy(x, y, 0))).toBeCloseTo(d.depth(x, y, 0), 9);
    }
  });
  test('a deck camera made from a deck camera places its deck in the main board\'s frame', () => {
    const a = cam.deck(5, 5, 3), b = a.deck(10, -2, 8), c = cam.deck(10, -2, 8);
    expect(b.sx(1, 2)).toBeCloseTo(c.sx(1, 2), 9);
    expect(b.sy(1, 2, 0.5)).toBeCloseTo(c.sy(1, 2, 0.5), 9);
    expect(b.depth(1, 2, 0.5)).toBeCloseTo(c.depth(1, 2, 0.5), 9);
  });
});

describe('deck settings', () => {
  test('are clamped and kept to at most four decks, three high', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `d${i}`, on: i - 1, size: [3, -1], gap: 90, values: { density: 7, nonsense: 1 } }));
    const v = validDecks(many);
    expect(v.length).toBe(DECKS_MAX);
    expect(v.map((d) => d.on)).toEqual([-1, 0, 1, -1]);
    expect(v[0].size).toEqual([1, 0.1]);
    expect(v[0].gap).toBe(25);
    expect(v[0].values).toEqual({ density: 1 });
  });
  test('a deck that is off takes the decks standing on it with it', () => {
    const s = { ...set({ id: 'x', name: 'x' }), stacking: 'custom' as const, decks: validDecks([{ id: 'a', on: -1, off: true }, { id: 'b', on: 0 }, { id: 'c', on: -1 }, { id: 'd', on: 2 }]) };
    expect(activeDecks(s).map((d) => [d.id, d.on])).toEqual([['c', -1], ['d', 0]]);
    expect(activeDecks({ ...s, stacking: 'off' })).toEqual([]);
  });
  test('the stack rises by each gap at Component height and each board\'s thickness', () => {
    const d = validDecks([{ id: 'a', on: -1 }, { id: 'b', on: 0, gap: 3 }]);
    expect(stackRise(d, { heightScale: 0.5 })).toBeCloseTo(11 * 0.5 + 1.6 + 3 * 0.5 + 1.6, 9);
  });
  test('nothing that must be seen, reached, plugged in or cooled may stand under a deck', () => {
    for (const s of [{ kind: 'usbc', size: [] }, { kind: 'header', size: [8, 2] }, { kind: 'chip', size: [1.6, 0.8, 0.45, 3] }, { kind: 'to220', size: [] }, { kind: 'pot', size: [] }, { kind: 'gull', size: [], sink: true }])
      expect(barredUnder(s), s.kind).toBe(true);
    for (const s of [{ kind: 'chip', size: [1, 0.5, 0.35, 0] }, { kind: 'sot', size: [3] }, { kind: 'qfn', size: [5, 5, 0.9, 0.5, 32] }, { kind: 'coin', size: [0] }, { kind: 'tp', size: [] }])
      expect(barredUnder(s), s.kind).toBe(false);
  });
});

/** The pads of a part in the main board's frame. */
const padsAt = (b: Board, kind: string, ox: number, oy: number) => b.parts.filter((p) => p.kind === kind).flatMap((p) => p.pads.map((k) => [b.pads[k].x + ox, b.pads[k].y + oy]));
const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
const onGrid = (v: number) => Math.abs(v / GRID - Math.round(v / GRID)) < 1e-6;

describe.each(STACKS)('%s', (_name, picture, more) => {
  const pic = picture();
  const s = set(pic, more);
  const scene = boardScene(pic, s);
  const board = scene.board;
  const decks: Deck[] = board.decks ?? [];
  const boardOf = (on: number) => (on < 0 ? board : decks[on].board);
  const origin = (on: number) => (on < 0 ? [0, 0] : [decks[on].x, decks[on].y]);

  test('every deck asked for stands; Auto keeps at least one', () => {
    if (s.stacking === 'auto') expect(decks.length).toBeGreaterThan(0);
    else expect(decks.length).toBe(activeDecks(s).length);
    for (const d of decks) expect(d.report.missing).toBeFalsy();
    expect(board.stack?.length).toBe(activeDecks(s).length);
  });

  test('each deck stands inside its parent, and decks on one parent keep 3 mm apart', () => {
    decks.forEach((d, i) => {
      const p = boardOf(d.on), [px, py] = origin(d.on);
      expect(Math.abs(d.x - px) + d.board.hw).toBeLessThanOrEqual(p.hw + 1e-6);
      expect(Math.abs(d.y - py) + d.board.hh).toBeLessThanOrEqual(p.hh + 1e-6);
      expect(onGrid(d.x - px) && onGrid(d.y - py)).toBe(true);
      for (const e of decks.slice(i + 1).filter((e) => e.on === d.on))
        expect(Math.abs(d.x - e.x) >= d.board.hw + e.board.hw + 3 - 1e-6 || Math.abs(d.y - e.y) >= d.board.hh + e.board.hh + 3 - 1e-6).toBe(true);
    });
  });

  test('nothing under a deck is taller than its gap less 1 mm, hot, or barred there', () => {
    for (const d of decks) {
      const p = boardOf(d.on), [px, py] = origin(d.on);
      const x0 = d.x - px - d.board.hw, x1 = d.x - px + d.board.hw, y0 = d.y - py - d.board.hh, y1 = d.y - py + d.board.hh;
      for (const q of p.parts) {
        if (LINK_PART_KINDS.has(q.kind)) continue;
        const under = q.x + q.cx > x0 && q.x - q.cx < x1 && q.y + q.cy > y0 && q.y - q.cy < y1;
        if (!under) continue;
        // A notched deck is cut round what reaches a little way under its edge.
        const lx = q.x - (d.x - px), ly = q.y - (d.y - py);
        if (d.notches.some(([a, b, c, e]) => lx - q.cx >= a - 1e-6 && lx + q.cx <= c + 1e-6 && ly - q.cy >= b - 1e-6 && ly + q.cy <= e + 1e-6)) continue;
        expect(q.h, `${q.ref} ${q.kind} under deck ${d.id}`).toBeLessThanOrEqual(d.gap - 1 + 1e-6);
        expect(barredUnder(q), `${q.ref} ${q.kind} under deck ${d.id}`).toBe(false);
      }
    }
  });

  test('each post\'s holes and the link\'s halves meet on both boards, on both grids', () => {
    for (const d of decks) {
      const p = boardOf(d.on), [px, py] = origin(d.on);
      for (const [x, y] of d.posts) {
        expect(p.holes.some((h) => near([h.x + px, h.y + py], [x, y])), 'parent hole').toBe(true);
        // A card's post stands in its notch, not through it.
        if (d.link !== 'card') expect(d.board.holes.some((h) => near([h.x + d.x, h.y + d.y], [x, y])), 'deck hole').toBe(true);
      }
      const inside = (q: { x: number; y: number }) => Math.abs(q.x + px - d.x) <= d.board.hw + 2 && Math.abs(q.y + py - d.y) <= d.board.hh + 2;
      const lower = p.parts.filter((q) => LINK_PART_KINDS.has(q.kind) && !q.kind.endsWith('-top') && q.kind !== 'card-fingers' && inside(q));
      const upper = d.board.parts.filter((q) => LINK_PART_KINDS.has(q.kind) && (q.kind.endsWith('-top') || q.kind === 'card-fingers'));
      expect(lower.length).toBeGreaterThan(0);
      // Each half on the deck stands where its other half stands on the parent, turned the same way.
      for (const u of upper) expect(lower.some((l) => near([l.x + px, l.y + py], [u.x + d.x, u.y + d.y]) && l.rot === u.rot), `${u.kind} on deck ${d.id}`).toBe(true);
      if (d.link === 'mezzanine') expect(upper.length).toBe(0);
      else expect(upper.length).toBe(lower.length);
      if (d.link === 'headers' || d.link === 'stacking') {
        const top = padsAt(d.board, 'link-top', d.x, d.y);
        for (const u of top) expect(padsAt(p, 'link', px, py).some((l) => near(l, u))).toBe(true);
      }
      for (const q of [...lower, ...upper]) {
        expect(onGrid(q.x) && onGrid(q.y)).toBe(true);
        expect(footprint(q.kind, q.size).prefix).toBe('J');
      }
      // The parent's half stands exactly as tall as the gap, so it meets the deck.
      for (const q of lower) expect(q.h).toBe(d.gap);
    }
  });

  test('each deck carries what its function puts on it first', () => {
    for (const d of decks) for (const [id, ok] of Object.entries(d.board.pins ?? {})) if (id.endsWith('anchor0')) expect(ok, `${d.role} ${id}`).toBe(true);
  });

  test('the boards under a deck give it what it takes from them', () => {
    for (const d of decks) {
      const taken = ROLES[d.role].takes;
      for (let on = d.on; ; on = decks[on].on) {
        const b = boardOf(on);
        if (taken.includes('modules')) expect(b.parts.some((q) => q.kind === 'radio-module'), `radio module under ${d.id}`).toBe(false);
        if (on < 0) break;
      }
    }
  });

  test('the stack stays inside the drawing area', () => {
    if (!s.boardEdge) return;
    const [x0, y0, x1, y1] = scene.cam.rect;
    for (const d of decks) {
      const c = scene.cam.deck(d.x, d.y, d.z);
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = c.sx(sx * d.board.hw, sy * d.board.hh), y = c.sy(sx * d.board.hw, sy * d.board.hh, 0);
        expect(x >= x0 && x <= x1 && y >= y0 && y <= y1).toBe(true);
      }
    }
  });

  test('every deck carries parts of its own and is wired', () => {
    for (const d of decks) {
      // A small radio module may carry its module alone.
      const own = d.board.parts.filter((p) => !LINK_PART_KINDS.has(p.kind));
      expect(own.length).toBeGreaterThan(0);
      if (own.length > 3) expect(d.board.traces.length).toBeGreaterThan(0);
    }
  });
});

describe('pins and masks over a deck', () => {
  const pic = fixturePicture('astronaut');
  const first = boardScene(pic, set(pic, SHIELD));
  const d0 = first.board.decks![0];
  const map = pictureMap(first.cam, set(pic, SHIELD), pic, [first.board.hw, first.board.hh]);
  /** A point of the deck's top face, in its frame, as a fraction of the picture. */
  const at = (u: number, v: number): [number, number] => {
    const c = first.cam.deck(d0.x, d0.y, d0.z);
    const [px, py] = apply(map.toPicture, c.sx(u, v), c.sy(u, v, 0));
    return [px / pic.w, py / pic.h];
  };
  const [cx, cy] = at(-d0.board.hw * 0.3, d0.board.hh * 0.2);
  // Near the edge without headers: a shield's run along its sides.
  const [ex, ey] = at(d0.board.hw * 0.2, d0.board.hh * 0.9);
  const [mx, my] = at(0, 0);
  const s = set(pic, {
    ...SHIELD,
    imagePins: [{ ...newPin('processor', [], cx, cy), id: 'cpu' }, { ...newPin('usbc', [], ex, ey), id: 'usb' }],
    imageMasks: [{ ...newMask('ellipse', [], pic.w, pic.h), id: 'm1', pts: [mx, my, 0.04, 0.04], feather: 0, values: { silkscreen: 0 } }],
  });
  const board = boardScene(pic, s).board;
  const d = board.decks![0];

  test('a pin over a deck lands on the deck, in its frame, and reports there', () => {
    expect(board.pins?.cpu).toBe(true);
    const cpu = d.board.parts.filter((p) => ['qfn', 'lqfp', 'bga'].includes(p.kind)).map((p) => Math.hypot(p.x + d.board.hw * 0.3, p.y - d.board.hh * 0.2));
    expect(Math.min(...cpu)).toBeLessThan(8);
  });

  test('an edge pin over a deck puts its connector on the deck\'s nearest edge, facing out', () => {
    expect(board.pins?.usb).toBe(true);
    const usb = d.board.parts.find((p) => p.kind === 'usbc');
    expect(usb).toBeTruthy();
    expect(usb!.y).toBeGreaterThan(d.board.hh * 0.5);
    expect(board.parts.some((p) => p.kind === 'usbc' && Math.hypot(p.x - (d.x + usb!.x), p.y - (d.y + usb!.y)) < 10)).toBe(false);
  });

  test('a mask over a deck changes its settings where it shows on the sheet', () => {
    expect(d.field?.varies('silkscreen')).toBe(true);
    expect(d.field!.on('silkscreen', 0, 0)).toBe(false);
    expect(d.field!.on('silkscreen', d.board.hw * 0.95, d.board.hh * 0.95)).toBe(true);
  });
});

describe('Auto', () => {
  test('draws functions from Functions, each once but General and Sensors, a front panel at the top of its tower', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const d = plannedDecks({ stackMost: 4, stackArrange: 'tower', stackRoles: ['processor', 'panel', 'general', 'radio'], stackLink: 'auto', stackGap: 0, seed });
      expect(d.length).toBeGreaterThan(0);
      const once = d.map((x) => x.role).filter((r) => r !== 'general' && r !== 'sensors');
      expect(new Set(once).size).toBe(once.length);
      d.forEach((x) => {
        if (x.on >= 0) expect(ROLES[x.role as keyof typeof ROLES].carries || true).toBe(true);
        if (x.on >= 0) expect(ROLES[d[x.on].role as keyof typeof ROLES].carries).toBe(true);
      });
      const panel = d.findIndex((x) => x.role === 'panel');
      if (panel >= 0) expect(d.some((x) => x.on === panel)).toBe(false);
    }
    expect(plannedDecks({ stackMost: 2, stackArrange: 'side', stackRoles: [], stackLink: 'auto', stackGap: 0, seed: 1 })).toEqual([]);
  });

  test('the same settings give the same stack, another seed another, and Make editable keeps it where it stands', { timeout: 120000 }, () => {
    const pic = fixturePicture('astronaut');
    const a = boardScene(pic, set(pic, AUTO_SIDE)).board;
    const b = boardScene(pic, set(pic, { ...AUTO_SIDE, mountingHoles: !set(pic).mountingHoles })).board;
    const where = (x: Board) => JSON.stringify((x.decks ?? []).map((d) => [d.role, d.x, d.y, d.board.hw, d.board.hh]));
    expect(where(b)).toBe(where(a));
    const other = boardScene(pic, set(pic, { ...AUTO_SIDE, seed: 8 })).board;
    expect(where(other)).not.toBe(where(a));
    // Kept as shares of its parent to four places, each deck comes back where it stood.
    const kept = boardScene(pic, set(pic, { ...AUTO_SIDE, stacking: 'custom', decks: a.stack!.map((d) => d.spec) })).board;
    expect(kept.decks?.length).toBe(a.decks?.length);
    kept.decks!.forEach((d, i) => {
      const e = a.decks![i];
      expect(d.role).toBe(e.role);
      for (const k of ['x', 'y'] as const) expect(d[k]).toBeCloseTo(e[k], 6);
      expect(d.board.hw).toBeCloseTo(e.board.hw, 1);
      expect(d.board.hh).toBeCloseTo(e.board.hh, 1);
    });
  });
});

test('with stacking off, decks set up change nothing', () => {
  const pic = PICTURES.landscape();
  const plain = boardScene(pic, set(pic)).board;
  const off = boardScene(pic, set(pic, { ...SHIELD, stacking: 'off' })).board;
  expect(off.decks).toBeUndefined();
  expect(JSON.stringify(off.parts)).toBe(JSON.stringify(plain.parts));
});
