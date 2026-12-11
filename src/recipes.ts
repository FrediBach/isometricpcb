/** Parts, pin assignments and copper shared by placement, routing and the drawing lab. */
import { axes, type Pad, type Part } from './board';
import { CAP, CHIPS, footprint, GULLS, LED, RES } from './footprints';

/** The board's component placement pitch in millimetres. */
export const pitch = 1.27;
type Rot = Part['rot'];
/** A component site in the recipe frame. */
export type Site = { kind: string; size: number[]; x: number; y: number; rot: Rot };
/** Component and pad indices within a recipe. */
export type Terminal = [number, number];
/** A required connection before binding its two terminals to board pads. */
export type Wire = { from: Terminal; to: Terminal; pts: number[]; width: number; bridge?: [number, number, number, number] };
/** A set of parts and routes that must fit together. */
export type Recipe = { nets?: string[]; name: string; sites: Site[]; wires: Wire[] };

/** A connection binds actual board pads to an octilinear route reserved at placement. */
export type Connection = { signal: string; from: number; to: number; pts: number[]; width: number; bridge?: [number, number, number, number] };
/** Every connection in a placed assembly has its own reserved copper. */
export type Assembly = { kind: string; parts: number[]; ports: number[]; connections: Connection[]; onStrip?: true };

/** Top-side portions of a connection, ending at paired vias on a layer change. */
export function topPaths(c: Pick<Connection, 'bridge' | 'pts'>): number[][] {
  if (!c.bridge) return [c.pts];
  return [
    [...c.pts.slice(0, 4), ...c.bridge.slice(0, 2)],
    [...c.bridge.slice(2), ...c.pts.slice(4)],
  ];
}

/** Make a site from whole placement-grid steps. */
export const site = (kind: string, size: number[], i: number, j: number, rot: Rot = 0): Site => ({ kind, size, x: i * pitch, y: j * pitch, rot });
const passive = (cls: number, i: number, j: number, rot: Rot = 0) => site('chip', [...CHIPS['0805'], cls], i, j, rot);

/** Locate one terminal in the recipe frame. */
export function padAt(s: Site, k: number): [number, number] {
  const pad = footprint(s.kind, s.size).pads[k];
  const [u, v, a, b] = axes(s.rot);
  return [s.x + u * pad.a + a * pad.b, s.y + v * pad.a + b * pad.b];
}

/** Join two local pads with an octilinear bend. */
export function wire(sites: Site[], from: Terminal, to: Terminal, vertical = false, width = 0.2): Wire {
  const a = padAt(sites[from[0]], from[1]),
    b = padAt(sites[to[0]], to[1]);
  const u = vertical ? 1 : 0,
    v = 1 - u;
  const run = b[u] - a[u],
    rise = b[v] - a[v];
  const diagonal = Math.min(Math.abs(run), Math.abs(rise));
  const p = [...a],
    q = [...b];
  p[u] += (Math.sign(run) * (Math.abs(run) - diagonal)) / 2;
  q[u] -= (Math.sign(run) * (Math.abs(run) - diagonal)) / 2;
  p[v] += (Math.sign(rise) * (Math.abs(rise) - diagonal)) / 2;
  q[v] -= (Math.sign(rise) * (Math.abs(rise) - diagonal)) / 2;
  return { from, to, pts: [...a, ...p, ...q, ...b], width };
}

/** Facing pin banks with one ordered connection per lane. */
export function bus(lanes: number, length: number, offset: number, end = 'header'): Recipe {
  const sites = [site('header', [lanes, 1], 0, 0, 1), site(end, [lanes, 1], length, offset, 1)];
  const wires = Array.from({ length: lanes }, (_, k) => wire(sites, [0, k], [1, k]));
  return { name: end === 'header' ? 'pin bus' : 'input channels', sites, wires };
}

/** A driver beside the source bank has its supply bypassed and one output tapped onto the bus. */
export function bufferedBus(lanes: number, length: number, rise: number): Recipe {
  const bank = bus(lanes, length, rise);
  const sites = [...bank.sites, site('gull', [...GULLS['SOIC-8']], -7, 0, 1), passive(CAP, -13, -2)];
  const wires = [...bank.wires, wire(sites, [2, 0], [0, 0]), wire(sites, [2, 7], [3, 1])];
  const nets = [...bank.wires.map((_, i) => 'D' + i), 'D0', 'VDD'];
  return { name: 'buffered bus', sites, wires, nets };
}

/** A low-profile driver pair has a 0.95 mm pin pitch for narrower image strokes. */
export function drivers(length: number, rise: number): Recipe {
  const sites = [site('sot', [6], 0, 0, 1), site('sot', [6], length, rise, 3)];
  const wires = [0, 1, 2].map((k) => wire(sites, [0, k], [1, 2 - k]));
  return { name: 'line drivers', sites, wires };
}
/** Crossing pin banks with a paired layer change on the secondary bundle. */
export function crossing(span: number): Recipe {
  const n = 3,
    sites = [
      site('header', [n, 1], -span, -span + 3, 1),
      site('header', [n, 1], span, span - 3, 1),
      site('header', [n, 1], -span, span - 3, 1),
      site('sip', [n], span, -span + 3, 1),
    ];
  const wires: Wire[] = [];
  for (let k = 0; k < n; k++) {
    wires.push(wire(sites, [0, k], [1, k]));
    const w = wire(sites, [2, k], [3, k]);
    const y = w.pts[1] - (span - 3) * pitch;
    w.bridge = [-4.5, y + 4.5, 4.5, y - 4.5];
    wires.push(w);
  }
  return { name: 'crossing', sites, wires };
}

/** Clock, supply and configuration circuits in the local placement grid. */
export function localRecipes(): Recipe[] {
  const logic = site('gull', [...GULLS['SOIC-8']], 0, 0);
  const sites = [logic, site('crystal', [3.2, 1.5, 0.9, 1], 0, -6), passive(CAP, -4, -6), passive(CAP, 4, -6), passive(CAP, -2, 5, 1)];
  const power = [
    site('sot223', [], 0, 0),
    site('toroid', [], 0, 11, 1),
    site('can', [5, 6], 0, 20, 1),
    passive(CAP, -5, 17, 1),
    site('header', [2, 1], 1, -7),
  ];
  const adjust = [site('trimmer', [], 0, 0), passive(RES, -2, -6, 1), passive(RES, 2, -6, 1), site('tp', [1.5], 0, -5)];
  const backup = [site('coin', [], 0, 0), { ...logic, x: 18 * pitch, rot: 1 as Rot }, passive(CAP, 12, 3, 1)];
  const controller = [
    site('gull', [...GULLS['LQFP-32']], 0, 0),
    site('crystal', [3.2, 1.5, 0.9, 1], 0, -8),
    passive(CAP, -4, -8),
    passive(CAP, 4, -8),
    passive(CAP, 3, -6, 1),
  ];
  const config = [site('dip-switch', [4], 0, 0), site('sip', [4], 0, 8)];
  return [
    {
      name: 'controller',
      nets: ['XIN', 'XOUT', 'XIN', 'XOUT', 'VDD'],
      sites: controller,
      wires: [
        wire(controller, [0, 2], [1, 0], true),
        wire(controller, [0, 5], [1, 1], true),
        wire(controller, [1, 0], [2, 1]),
        wire(controller, [1, 1], [3, 0]),
        wire(controller, [0, 6], [4, 1], true),
      ],
    },
    {
      name: 'clock',
      nets: ['XIN', 'XOUT', 'XIN', 'XOUT', 'VDD'],
      sites,
      wires: [
        wire(sites, [0, 0], [1, 0], true),
        wire(sites, [0, 2], [1, 1], true),
        wire(sites, [1, 0], [2, 1]),
        wire(sites, [1, 1], [3, 0]),
        wire(sites, [0, 7], [4, 0], true),
      ],
    },
    { name: 'logic', sites: [logic, sites[4]], wires: [wire([logic, sites[4]], [0, 7], [1, 0], true)] },
    {
      name: 'power filter',
      nets: ['VIN', 'SW', 'VOUT', 'VOUT'],
      sites: power,
      wires: [
        wire(power, [4, 1], [0, 2], true, 0.5),
        wire(power, [0, 3], [1, 0], true, 0.5),
        wire(power, [1, 1], [2, 0], true, 0.5),
        wire(power, [2, 0], [3, 0], false, 0.5),
      ],
    },
    {
      name: 'adjustment',
      nets: ['HIGH', 'LOW', 'WIPER'],
      sites: adjust,
      wires: [wire(adjust, [0, 0], [1, 1], true), wire(adjust, [0, 2], [2, 1], true), wire(adjust, [0, 1], [3, 0], true)],
    },
    { name: 'backup supply', nets: ['VBAT', 'VBAT'], sites: backup, wires: [wire(backup, [0, 1], [2, 0]), wire(backup, [2, 0], [1, 7])] },
    { name: 'configuration', sites: config, wires: Array.from({ length: 4 }, (_, k) => wire(config, [0, k + 4], [1, k], true)) },
  ];
}

/** Recipes wired as a bus: both ends of each wire escape along the recipe's own x axis. */
const BUSES = new Set(['pin bus', 'input channels', 'buffered bus', 'crossing']);

/** Bind the recipe terminals and spare anchor ports to the placed pads. */
export function bindRecipe(recipe: Recipe, connections: Wire[], placed: Part[], pads: Pad[], first: number, rot: Rot): Assembly {
  const [u, v] = axes(rot);
  const links = connections.map(({ from, to, pts, width, bridge }, i) => ({
    signal: recipe.nets?.[i] ?? `N${i + 1}`,
    from: placed[from[0]].pads[from[1]],
    to: placed[to[0]].pads[to[1]],
    pts,
    width,
    bridge,
  }));
  if (recipe.name === 'clock' || recipe.name === 'controller') {
    for (const w of links.slice(0, 2)) pads[w.from].role = pads[w.to].role = 'sig';
    for (const i of [2, 3]) for (const k of placed[i].pads) pads[k].role = 'gnd';
    pads[placed[2].pads[1]].role = pads[placed[3].pads[0]].role = 'sig';
  }
  if (BUSES.has(recipe.name)) {
    const anchor = new Set(placed[0].pads);
    for (const c of links.filter((c) => anchor.has(c.from) || recipe.name === 'crossing')) {
      pads[c.from].out = [u, v];
      pads[c.to].out = [-u, -v];
      pads[c.from].role = pads[c.to].role = 'sig';
    }
  }
  if (recipe.name === 'buffered bus') pads[placed[0].pads[0]].out = undefined;
  const wired = new Set(links.flatMap((w) => [w.from, w.to]));
  const ports = placed.flatMap((p) => p.pads).filter((k) => !wired.has(k) && pads[k].role !== 'nc');
  return { kind: recipe.name, parts: placed.map((_, i) => first + i), ports, connections: links };
}

/** A series resistor feeding a shunt capacitor along a component-grid run. */
export function rcStage(length: number, rise: number, cls: '1206' | '0805' | '0603' = '0603'): Recipe {
  const sites = [site('chip', [...CHIPS[cls], RES], 0, 0), site('chip', [...CHIPS[cls], CAP], length, rise)];
  return { name: 'RC stage', sites, wires: [wire(sites, [0, 1], [1, 0])] };
}

/** A bank of parallel RC channels, one resistor and shunt capacitor on each line. */
export function rcChannels(count: number, length: number, rise: number): Recipe {
  const sites: Site[] = [], wires: Wire[] = [];
  for (let j = 0; j < count; j++) {
    sites.push(site('chip', [...CHIPS['0402'], RES], 0, j), site('chip', [...CHIPS['0402'], CAP], length, j + rise));
    wires.push(wire(sites, [2 * j, 1], [2 * j + 1, 0]));
  }
  return { name: 'RC channels', sites, wires };
}

/** Low-profile circuits for the structural correction, tried in decreasing body size. */
export function channelRecipes(): Recipe[] {
  const channels: Recipe[] = [];
  for (const cls of ['1206', '0805'] as const)
    for (const length of [5, 4, 3])
      for (const rise of [0, 1, -1, 2, -2]) channels.push(rcStage(length, rise, cls));
  for (const cls of ['1206', '0805', '0603'] as const)
    for (const length of [4, 3, 2])
      for (const rise of [0, 1, -1, 2, -2]) {
        const sites = [site('chip', [...CHIPS[cls], RES], 0, 0), site('chip', [...CHIPS['0402'], CAP], length, rise, 1)];
        const pin = rise < 0 ? 1 : 0;
        channels.push({ name: 'RC stage', sites, wires: [wire(sites, [0, 1], [1, pin])] });
      }
  // A parallel RC termination carries its two rails past the ends of both bodies.
  for (const cls of ['0805', '0603', '0402'] as const)
    for (const separation of [2, 1]) {
      const sites = [site('chip', [...CHIPS[cls], RES], 0, 0), site('chip', [...CHIPS[cls], CAP], 0, separation)];
      const wires = [0, 1].map((k) => {
        const w = wire(sites, [0, k], [1, k]);
        const [x, y] = padAt(sites[0], k),
          end = sites[1].y,
          side = k ? 1 : -1;
        const exit = x + side * 0.55,
          rail = exit + side * 0.3;
        w.pts = [x, y, exit, y, rail, y + 0.3, rail, end - 0.3, exit, end, x, end];
        return w;
      });
      channels.push({ name: 'RC termination', sites, wires });
    }
  for (const length of [3.6, 2.4])
    for (const rise of [0, 1, -1]) {
      const sites = [site('diode', [length, 1.45, 0.95], 0, 0), site('chip', [...CHIPS['0603'], CAP], 4, rise)];
      channels.push({ name: 'clamp', sites, wires: [wire(sites, [0, 1], [1, 0])] });
    }
  for (const cls of ['1206', '0805', '0603'] as const)
    for (const rise of [0, 1, -1]) {
      const sites = [site('chip', [...CHIPS[cls], LED], 0, 0), site('chip', [...CHIPS['0603'], RES], 3, rise)];
      channels.push({ name: 'indicator', sites, wires: [wire(sites, [0, 1], [1, 0])] });
    }
  // Short pairs pack a narrow stroke with identifiable component bodies.
  for (const cls of ['1206', '0805', '0603', '0402'] as const)
    for (const run of [3, 2])
      for (const rise of [0, 1, -1]) {
        const sites = [site('chip', [...CHIPS[cls], RES], 0, 0), site('chip', [...CHIPS[cls], CAP], run, rise)];
        channels.push({ name: 'RC stage', sites, wires: [wire(sites, [0, 1], [1, 0])] });
      }
  for (const cls of ['0603', '0402'] as const) {
    const sites = [site('chip', [...CHIPS[cls], RES], 0, 0), site('chip', [...CHIPS[cls], CAP], 0, 1, 2)];
    const w = wire(sites, [0, 1], [1, 0]);
    const [ax, ay] = padAt(sites[0], 1),
      [bx, by] = padAt(sites[1], 0);
    w.pts = [ax, ay, ax + 0.8, ay, ax + 1.1, ay + 0.3, bx + 1.1, by - 0.3, bx + 0.8, by, bx, by];
    channels.push({ name: 'RC stage', sites, wires: [w] });
  }
  for (const count of [3, 2, 1])
    for (const length of [10, 5, 3])
      for (const rise of [0, length - 2, 2 - length]) channels.push(rcChannels(count, length, rise));
  for (const cls of ['0805', '0603', '0402'] as const)
    for (const [run, rise] of [
      [2, 0],
      [2, 1],
      [2, -1],
      [1, 1],
      [1, -1],
    ]) {
      const sites = [site('chip', [...CHIPS[cls], RES], 0, 0), site('tp', [0.8], run, rise)];
      channels.push({ name: 'sense resistor', sites, wires: [wire(sites, [0, 1], [1, 0])] });
    }
  // Paired test lands still expose a supply rail where even a 0402 body would close a gap.
  for (const length of [7, 4, 2, 1])
    for (const rise of [0, length, -length]) {
      const sites = [site('tp', [0.7], 0, 0), site('tp', [0.7], length, rise)];
      channels.push({ name: 'test rail', sites, wires: [wire(sites, [0, 0], [1, 0], false, 0.5)] });
    }
  return channels;
}
