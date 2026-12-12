/**
 * Board art: an SVG laid into the board's copper or silkscreen as pure graphics, the way designers
 * hide a logo, a signature or an easter egg on a real board. Nothing is wired to it: placement,
 * routing, the pour and the silkscreen keep clear of it, and the board is laid out round it.
 *
 * The SVG is read here without a DOM, so the worker and the tests can read it: paths and the basic
 * shapes, groups, `use` and their transforms, and fill and stroke from attributes, inline styles
 * and simple style sheets. Dark paint lays copper (or ink); light paint painted over it cuts it
 * away again, as it covers it in the SVG. Text must be converted to outlines first.
 */
import { apply, compose, scaleOf, type Affine, type PictureMap } from './image-map';
import type { MotifSettings, Settings } from './settings';

/** What a shape is painted with: dark paint lays copper, light paint cuts it away, null is none. */
export type Paint = 'dark' | 'light' | null;

/** One shape of the artwork: its subpaths, whether each is closed, its fill and stroke, and its stroke width. */
export type ArtShape = { paths: number[][]; closed: boolean[]; fill: Paint; stroke: Paint; width: number };

/**
 * The artwork as read: shapes in paint order, centred on the origin, its longer side 1 long,
 * x right and y down as in the SVG. `w` and `h` are its width and height in those units.
 */
export type ArtGeometry = { shapes: ArtShape[]; w: number; h: number };

/** Artwork as the worker gets it: its content id and its shapes. */
export type ArtSource = { id: string; geometry: ArtGeometry };

/** A file that can't be used as board art, with a message that says why in plain words. */
export class UnreadableArt extends Error {}

/** Most points an artwork may flatten to: more is too detailed to lay out round, or to plot. */
const MAX_POINTS = 200_000;
/** How far a flattened curve may stray from the true one, as a share of the artwork's longer side. */
const TOLERANCE = 1 / 2500;

// ———————————————————————————————————————————————————— XML

type Node = { name: string; attrs: Record<string, string>; children: Node[] };

/** Containers whose contents are never painted where they stand. */
const SKIP = new Set(['defs', 'clippath', 'mask', 'symbol', 'pattern', 'marker', 'lineargradient', 'radialgradient', 'filter', 'metadata', 'title', 'desc', 'text', 'foreignobject', 'script', 'style', 'switch']);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e] ?? m));

/** The document as a tree of elements, and the text of its style sheets. */
function parseXml(text: string): { root: Node; css: string } {
  let css = '';
  const body = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_, s: string) => {
      css += s.replace(/<!\[CDATA\[|\]\]>/g, '') + '\n';
      return '';
    })
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const root: Node = { name: '#root', attrs: {}, children: [] };
  const stack: Node[] = [root];
  const tag = /<\s*(\/)?\s*([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/)?\s*>/g;
  const attr = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    const name = m[2].replace(/^.*:/, '').toLowerCase();
    if (m[1]) {
      // Close the nearest open element of this name, and anything left open inside it.
      const at = stack.map((n) => n.name).lastIndexOf(name);
      if (at > 0) stack.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (let a = attr.exec(m[3]); a; a = attr.exec(m[3])) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    attr.lastIndex = 0;
    const node: Node = { name, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
  }
  return { root, css };
}

// ———————————————————————————————————————————————————— Styles

type Rule = { test: (n: Node) => boolean; weight: number; decls: Record<string, string> };

/** Declarations as a map: `fill: red; stroke: none`. */
function declarations(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of text.split(';')) {
    const i = d.indexOf(':');
    if (i > 0) out[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).replace(/!important/i, '').trim();
  }
  return out;
}

/**
 * The style sheet's rules. Only the last compound selector of each counts (`g .logo` as
 * `.logo`): tag, class and id, which is what drawing programs write.
 */
function parseCss(css: string): Rule[] {
  const rules: Rule[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[^{;]*;/g, '');
  for (const m of clean.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const decls = declarations(m[2]);
    for (const sel of m[1].split(',')) {
      const last = sel.trim().split(/[\s>+~]+/).pop() ?? '';
      const parts = last.match(/^([a-zA-Z*][\w-]*)?((?:[.#][\w-]+)*)$/);
      if (!last || !parts) continue;
      const tag = parts[1] && parts[1] !== '*' ? parts[1].toLowerCase() : null;
      const classes = [...parts[2].matchAll(/\.([\w-]+)/g)].map((c) => c[1]);
      const id = parts[2].match(/#([\w-]+)/)?.[1];
      rules.push({
        weight: (id ? 100 : 0) + classes.length * 10 + (tag ? 1 : 0),
        decls,
        test: (n) => {
          if ((tag && n.name !== tag) || (id && n.attrs.id !== id)) return false;
          const own = new Set((n.attrs.class ?? '').split(/\s+/));
          return classes.every((c) => own.has(c));
        },
      });
    }
  }
  return rules;
}

/** Paint properties that pass from a group to what is in it. */
type Style = { fill: string; stroke: string; strokeWidth: number; fillOpacity: number; strokeOpacity: number; visible: boolean; color: string };

const PROPS = new Set(['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'opacity', 'display', 'visibility', 'color']);

/** An element's own properties: presentation attributes, then the style sheet, then its style attribute. */
function ownProps(n: Node, rules: Rule[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of PROPS) if (n.attrs[p] !== undefined) out[p] = n.attrs[p];
  const matched = rules.map((r, i) => ({ r, i })).filter(({ r }) => r.test(n)).sort((a, b) => a.r.weight - b.r.weight || a.i - b.i);
  for (const { r } of matched) Object.assign(out, pick(r.decls));
  if (n.attrs.style) Object.assign(out, pick(declarations(n.attrs.style)));
  return out;
}

const pick = (d: Record<string, string>) => Object.fromEntries(Object.entries(d).filter(([k]) => PROPS.has(k)));

/** A length in user units; units are dropped, and percentages count as nothing. */
function length(v: string | undefined, def = 0): number {
  if (v === undefined || /%\s*$/.test(v)) return def;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : def;
}

const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], lime: [0, 255, 0], blue: [0, 0, 255], yellow: [255, 255, 0],
  cyan: [0, 255, 255], aqua: [0, 255, 255], magenta: [255, 0, 255], fuchsia: [255, 0, 255], gray: [128, 128, 128], grey: [128, 128, 128],
  silver: [192, 192, 192], maroon: [128, 0, 0], navy: [0, 0, 128], olive: [128, 128, 0], purple: [128, 0, 128], teal: [0, 128, 128], orange: [255, 165, 0],
  gold: [255, 215, 0], pink: [255, 192, 203], ivory: [255, 255, 240], beige: [245, 245, 220], whitesmoke: [245, 245, 245], snow: [255, 250, 250],
  linen: [250, 240, 230], lightgray: [211, 211, 211], lightgrey: [211, 211, 211], gainsboro: [220, 220, 220], darkgray: [169, 169, 169], darkgrey: [169, 169, 169],
};

/** A colour's red, green and blue, or null if it isn't one this reader knows. */
function rgb(v: string): [number, number, number] | null {
  const s = v.trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  const hex = s.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) return [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16)) as [number, number, number];
    if (h.length === 6 || h.length === 8) return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
    return null;
  }
  const fn = s.match(/^rgba?\(([^)]*)\)$/);
  if (fn) {
    const c = fn[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map((x) => (x.endsWith('%') ? parseFloat(x) * 2.55 : parseFloat(x)));
    return c.length === 3 && c.every(Number.isFinite) ? (c as [number, number, number]) : null;
  }
  return null;
}

/** Light paint cuts copper away, dark paint lays it: by the colour's luminance. Colours this reader doesn't know count as dark. */
function paintOf(v: string, color: string, opacity: number): Paint {
  const s = v.trim().toLowerCase();
  if (s === 'none' || s === 'transparent' || opacity < 0.1) return null;
  const c = rgb(s === 'currentcolor' ? color : s);
  if (!c) return 'dark';
  const lin = (u: number) => ((u /= 255) <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]) > 0.45 ? 'light' : 'dark';
}

// ———————————————————————————————————————————————————— Transforms

const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

/** An SVG transform list as one affine map. */
function transform(v: string | undefined): Affine {
  let m = IDENTITY;
  if (!v) return m;
  for (const t of v.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi)) {
    const a = t[2].split(/[\s,]+/).filter(Boolean).map(Number);
    const r = (d: number) => (d * Math.PI) / 180;
    let next: Affine = IDENTITY;
    switch (t[1].toLowerCase()) {
      case 'matrix': if (a.length === 6) next = a as Affine; break;
      case 'translate': next = [1, 0, 0, 1, a[0] || 0, a[1] || 0]; break;
      case 'scale': next = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break;
      case 'rotate': {
        const c = Math.cos(r(a[0] || 0)), s = Math.sin(r(a[0] || 0));
        const [cx, cy] = [a[1] || 0, a[2] || 0];
        next = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
        break;
      }
      case 'skewx': next = [1, 0, Math.tan(r(a[0] || 0)), 1, 0, 0]; break;
      case 'skewy': next = [1, Math.tan(r(a[0] || 0)), 0, 1, 0, 0]; break;
    }
    if (next.every(Number.isFinite)) m = compose(m, next);
  }
  return m;
}

// ———————————————————————————————————————————————————— Path data

/**
 * A subpath before flattening: its start, then `L x y` and `C x1 y1 x2 y2 x y` steps, all in
 * user units before the element's transform.
 */
type Sub = { x: number; y: number; steps: number[][]; closed: boolean };

/** Path data as subpaths of lines and cubic curves; quadratics and arcs become cubics. Stops quietly at the first error, as browsers do. */
export function parsePath(d: string): Sub[] {
  const subs: Sub[] = [];
  let i = 0;
  const n = d.length;
  const space = () => { while (i < n && /[\s,]/.test(d[i])) i++; };
  const num = (): number | null => {
    space();
    const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(d.slice(i, i + 40));
    if (!m) return null;
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const flag = (): number | null => {
    space();
    if (d[i] === '0' || d[i] === '1') return d[i++] === '1' ? 1 : 0;
    return null;
  };
  let cx = 0, cy = 0, sx = 0, sy = 0;
  // The last control point, for smooth curves.
  let qx = 0, qy = 0, kind = '';
  let sub: Sub | null = null;
  const start = () => {
    if (!sub) {
      sub = { x: cx, y: cy, steps: [], closed: false };
      subs.push(sub);
    }
    return sub;
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => {
    start().steps.push([x1, y1, x2, y2, x, y]);
    cx = x; cy = y;
  };
  let cmd = '';
  while (i < n) {
    space();
    if (i >= n) break;
    if (/[a-zA-Z]/.test(d[i])) cmd = d[i++];
    else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? cx : 0, oy = rel ? cy : 0;
    const C = cmd.toUpperCase();
    if (C === 'Z') {
      if (sub) (sub as Sub).closed = true;
      cx = sx; cy = sy;
      sub = null;
      kind = 'Z';
      cmd = '';
      continue;
    }
    if (C === 'M') {
      const x = num(), y = num();
      if (x === null || y === null) break;
      cx = ox + x; cy = oy + y; sx = cx; sy = cy;
      sub = null;
      start();
      // Pairs after a move are lines.
      cmd = rel ? 'l' : 'L';
      kind = 'M';
      continue;
    }
    if (C === 'L' || C === 'H' || C === 'V') {
      const a = num();
      if (a === null) break;
      let x = cx, y = cy;
      if (C === 'H') x = ox + a;
      else if (C === 'V') y = oy + a;
      else {
        const b = num();
        if (b === null) break;
        x = ox + a; y = oy + b;
      }
      start().steps.push([x, y]);
      cx = x; cy = y;
      kind = 'L';
      continue;
    }
    if (C === 'C' || C === 'S') {
      const v: number[] = [];
      for (let k = 0; k < (C === 'C' ? 6 : 4); k++) {
        const a = num();
        if (a === null) break;
        v.push(a);
      }
      if (v.length < (C === 'C' ? 6 : 4)) break;
      let x1: number, y1: number;
      if (C === 'C') {
        x1 = ox + v[0]; y1 = oy + v[1];
        v.splice(0, 2);
      } else [x1, y1] = kind === 'C' ? [2 * cx - qx, 2 * cy - qy] : [cx, cy];
      const [x2, y2, x, y] = [ox + v[0], oy + v[1], ox + v[2], oy + v[3]];
      cubic(x1, y1, x2, y2, x, y);
      qx = x2; qy = y2; kind = 'C';
      continue;
    }
    if (C === 'Q' || C === 'T') {
      let x1: number, y1: number;
      if (C === 'Q') {
        const a = num(), b = num();
        if (a === null || b === null) break;
        x1 = ox + a; y1 = oy + b;
      } else [x1, y1] = kind === 'Q' ? [2 * cx - qx, 2 * cy - qy] : [cx, cy];
      const a = num(), b = num();
      if (a === null || b === null) break;
      const x = ox + a, y = oy + b;
      const [x0, y0] = [cx, cy];
      cubic(x0 + ((x1 - x0) * 2) / 3, y0 + ((y1 - y0) * 2) / 3, x + ((x1 - x) * 2) / 3, y + ((y1 - y) * 2) / 3, x, y);
      qx = x1; qy = y1; kind = 'Q';
      continue;
    }
    if (C === 'A') {
      const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), a = num(), b = num();
      if (rx === null || ry === null || rot === null || large === null || sweep === null || a === null || b === null) break;
      arc(cx, cy, Math.abs(rx), Math.abs(ry), rot, !!large, !!sweep, ox + a, oy + b, cubic, (x, y) => { start().steps.push([x, y]); cx = x; cy = y; });
      kind = 'A';
      continue;
    }
    break;
  }
  return subs;
}

/** An elliptical arc as cubic curves (SVG's endpoint form, radii grown if too small). */
function arc(x0: number, y0: number, rx: number, ry: number, rot: number, large: boolean, sweep: boolean, x: number, y: number, cubic: (...v: [number, number, number, number, number, number]) => void, line: (x: number, y: number) => void): void {
  if (rx === 0 || ry === 0) return line(x, y);
  if (x0 === x && y0 === y) return;
  const phi = (rot * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const x1 = c * dx + s * dy, y1 = -s * dx + c * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
  const cxp = (k * rx * y1) / ry, cyp = (-k * ry * x1) / rx;
  const ccx = c * cxp - s * cyp + (x0 + x) / 2, ccy = s * cxp + c * cyp + (y0 + y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = angle(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = angle((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9);
  const h = dt / segs, kk = (4 / 3) * Math.tan(h / 4);
  const at = (t: number): [number, number, number, number] => {
    const ct = Math.cos(t), st = Math.sin(t);
    // The point and its derivative along t, on the turned ellipse.
    return [ccx + rx * ct * c - ry * st * s, ccy + rx * ct * s + ry * st * c, -rx * st * c - ry * ct * s, -rx * st * s + ry * ct * c];
  };
  for (let i = 0; i < segs; i++) {
    const [ax, ay, adx, ady] = at(t0 + h * i);
    const [bx, by, bdx, bdy] = at(t0 + h * (i + 1));
    const last = i === segs - 1;
    cubic(ax + adx * kk, ay + ady * kk, bx - bdx * kk, by - bdy * kk, last ? x : bx, last ? y : by);
  }
}

/** A basic shape as path data. */
function shapePath(n: Node): string | null {
  const a = n.attrs;
  const L = (k: string, def = 0) => length(a[k], def);
  switch (n.name) {
    case 'path': return a.d ?? null;
    case 'rect': {
      const [x, y, w, h] = [L('x'), L('y'), L('width'), L('height')];
      if (!(w > 0 && h > 0)) return null;
      let rx = a.rx !== undefined ? L('rx') : a.ry !== undefined ? L('ry') : 0;
      let ry = a.ry !== undefined ? L('ry') : rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (!(rx > 0 && ry > 0)) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
    }
    case 'circle':
    case 'ellipse': {
      const [cx, cy] = [L('cx'), L('cy')];
      const rx = n.name === 'circle' ? L('r') : L('rx'), ry = n.name === 'circle' ? L('r') : L('ry', rx);
      if (!(rx > 0 && ry > 0)) return null;
      return `M${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}Z`;
    }
    case 'line': return `M${L('x1')} ${L('y1')}L${L('x2')} ${L('y2')}`;
    case 'polyline':
    case 'polygon': {
      const p = (a.points ?? '').trim();
      if (!p) return null;
      return `M${p}${n.name === 'polygon' ? 'Z' : ''}`;
    }
    default: return null;
  }
}

// ———————————————————————————————————————————————————— Reading

type Raw = { subs: Sub[]; m: Affine; fill: Paint; stroke: Paint; width: number; open: boolean };

/**
 * Read an SVG document into board art. Throws `UnreadableArt` when it isn't an SVG, or holds
 * nothing this reader can draw.
 */
export function readSvg(text: string): ArtGeometry {
  if (!/<svg[\s>]/i.test(text)) throw new UnreadableArt('That file isn’t an SVG.');
  const { root, css } = parseXml(text);
  const rules = parseCss(css);
  const ids = new Map<string, Node>();
  const index = (n: Node) => { if (n.attrs.id) ids.set(n.attrs.id, n); n.children.forEach(index); };
  index(root);
  const raws: Raw[] = [];
  let hasText = false;
  const base: Style = { fill: 'black', stroke: 'none', strokeWidth: 1, fillOpacity: 1, strokeOpacity: 1, visible: true, color: 'black' };

  const walk = (n: Node, m: Affine, inherited: Style, depth: number, using = false) => {
    if (depth > 64) return;
    if (n.name === 'text') hasText = true;
    if (SKIP.has(n.name) && !(using && n.name === 'symbol')) return;
    const p = ownProps(n, rules);
    if (p.display === 'none') return;
    const opacity = p.opacity !== undefined ? length(p.opacity, 1) : 1;
    if (opacity < 0.1) return;
    const style: Style = {
      fill: p.fill ?? inherited.fill,
      stroke: p.stroke ?? inherited.stroke,
      strokeWidth: p['stroke-width'] !== undefined ? length(p['stroke-width'], 1) : inherited.strokeWidth,
      fillOpacity: (p['fill-opacity'] !== undefined ? length(p['fill-opacity'], 1) : inherited.fillOpacity) * opacity,
      strokeOpacity: (p['stroke-opacity'] !== undefined ? length(p['stroke-opacity'], 1) : inherited.strokeOpacity) * opacity,
      visible: p.visibility ? p.visibility === 'visible' : inherited.visible,
      color: p.color ?? inherited.color,
    };
    let here = compose(m, transform(n.attrs.transform));
    if (n.name === 'svg' && depth > 0) here = compose(here, [1, 0, 0, 1, length(n.attrs.x), length(n.attrs.y)]);
    if (n.name === 'use') {
      const ref = (n.attrs.href ?? n.attrs['xlink:href'] ?? '').replace(/^#/, '');
      const target = ids.get(ref);
      if (!target || using) return;
      walk(target, compose(here, [1, 0, 0, 1, length(n.attrs.x), length(n.attrs.y)]), style, depth + 1, true);
      return;
    }
    const d = shapePath(n);
    if (d !== null) {
      if (!style.visible) return;
      const subs = parsePath(d);
      const open = n.name === 'line' || n.name === 'polyline';
      const fill = n.name === 'line' ? null : paintOf(style.fill, style.color, style.fillOpacity);
      const stroke = style.strokeWidth > 0 ? paintOf(style.stroke, style.color, style.strokeOpacity) : null;
      if (subs.length && (fill || stroke)) raws.push({ subs, m: here, fill, stroke, width: style.strokeWidth * scaleOf(here), open });
      return;
    }
    for (const c of n.children) walk(c, here, style, depth + 1, false);
  };
  for (const c of root.children) walk(c, IDENTITY, base, 0);
  if (!raws.length) throw new UnreadableArt(hasText ? 'This SVG has only text. Convert the text to outlines (paths) first.' : 'This SVG has no shapes to draw.');

  // How finely to flatten curves: a share of the whole artwork's size, from its control points.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x: number, y: number, r = 0) => {
    x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
  };
  for (const r of raws) for (const s of r.subs) {
    grow(...apply(r.m, s.x, s.y));
    for (const st of s.steps) for (let k = 0; k < st.length; k += 2) grow(...apply(r.m, st[k], st[k + 1]));
  }
  const size = Math.max(x1 - x0, y1 - y0);
  if (!(size > 0) || !Number.isFinite(size)) throw new UnreadableArt('This SVG has no shapes with any size.');
  const tol = size * TOLERANCE;

  // Flatten, in the document's own units after every transform.
  let points = 0;
  const shapes: ArtShape[] = raws.map((r) => {
    const paths: number[][] = [], closed: boolean[] = [];
    for (const s of r.subs) {
      const pts = [...apply(r.m, s.x, s.y)];
      for (const st of s.steps) {
        if (st.length === 2) { pts.push(...apply(r.m, st[0], st[1])); continue; }
        const [ax, ay] = [pts[pts.length - 2], pts[pts.length - 1]];
        const [bx, by] = apply(r.m, st[0], st[1]), [cx, cy] = apply(r.m, st[2], st[3]), [dx, dy] = apply(r.m, st[4], st[5]);
        const dd = Math.max(Math.hypot(ax - 2 * bx + cx, ay - 2 * by + cy), Math.hypot(bx - 2 * cx + dx, by - 2 * cy + dy));
        const steps = Math.max(1, Math.min(96, Math.ceil(Math.sqrt((0.75 * dd) / tol))));
        for (let k = 1; k <= steps; k++) {
          const t = k / steps, u = 1 - t;
          const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
          pts.push(a * ax + b * bx + c * cx + e * dx, a * ay + b * by + c * cy + e * dy);
        }
      }
      // A closed subpath ends where it began without repeating its first point.
      const isClosed = s.closed && !r.open;
      if (isClosed && pts.length > 4 && Math.hypot(pts[pts.length - 2] - pts[0], pts[pts.length - 1] - pts[1]) < tol) pts.length -= 2;
      if (pts.length < 4) continue;
      points += pts.length / 2;
      paths.push(pts);
      closed.push(isClosed);
    }
    return { paths, closed, fill: r.fill, stroke: r.stroke, width: r.width };
  }).filter((s) => s.paths.length);
  if (points > MAX_POINTS) throw new UnreadableArt('This SVG is too detailed to lay out round. Simplify its paths and try again.');
  if (!shapes.length) throw new UnreadableArt('This SVG has no shapes to draw.');

  // Its true extent, strokes included, then centred on the origin with its longer side 1 long.
  x0 = y0 = Infinity; x1 = y1 = -Infinity;
  for (const s of shapes) for (const p of s.paths) for (let k = 0; k < p.length; k += 2) grow(p[k], p[k + 1], s.stroke ? s.width / 2 : 0);
  const k = 1 / Math.max(x1 - x0, y1 - y0, 1e-9);
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  for (const s of shapes) {
    for (const p of s.paths) for (let i = 0; i < p.length; i += 2) { p[i] = (p[i] - mx) * k; p[i + 1] = (p[i + 1] - my) * k; }
    s.width *= k;
  }
  return { shapes, w: (x1 - x0) * k, h: (y1 - y0) * k };
}

// ———————————————————————————————————————————————————— On the board

/** The settings that place the artwork and say how it is drawn. */
export const ART_KEYS = ['art', 'artLayer', 'artX', 'artY', 'artSize', 'artTurn', 'artLine', 'artFill'] as const satisfies readonly (keyof Settings)[];

/** One shape on the board, in board mm: its fill as rings, its stroke as polylines (closed ones end on their first point) and width. */
export type BoardArtShape = { rings: number[][]; lines: number[][]; fill: Paint; stroke: Paint; width: number };

/** One design in paint order, with its own layer and fill treatment. */
export type ArtPrint = { layer: 'copper' | 'silk'; hatch: boolean; shapes: BoardArtShape[] };

/** Artwork on the board. A generated design can share the board with an independent SVG. */
export type BoardArt = ArtPrint & {
  /** Ground kept clear for both designs. */
  keep: ArtKeep;
  /** The generated design's editable settings, its clear ground and any SVG alongside it. */
  motif?: { settings: MotifSettings; frame: number[]; svg?: ArtPrint };
};

/** How far parts, copper and lettering keep from the artwork, mm. */
export const ART_CLEARANCE = 0.5;
/** The thinnest stroke the artwork is drawn with, board mm: what a fab can etch or print. */
const MIN_WIDTH = 0.12;

/**
 * The artwork on a board of half sizes `size`: centred at its place on the picture, its longer
 * side `artSize` of the shorter side of the picture that shows, turned by `artTurn` degrees
 * anticlockwise. Mapped through the picture onto the board, so it lies on the board as the
 * picture does.
 */
export function placeArt(geo: ArtGeometry, set: Pick<Settings, (typeof ART_KEYS)[number]>, map: PictureMap, [hw, hh]: [number, number]): BoardArt {
  const toBoard = artTransform(map, set.artX, set.artY, set.artSize, set.artTurn);
  const print = artPrint(geo, toBoard, set.artLayer, set.artFill, set.artLine);
  return { ...print, keep: new ArtKeep(print.shapes, hw, hh, ART_CLEARANCE) };
}

/** Map a centred artwork through its position and rotation on the picture to the board. */
export function artTransform(map: PictureMap, x: number, y: number, size: number, turn: number): Affine {
  const [vx0, vy0, vx1, vy1] = map.visible;
  const L = size * Math.max(1, Math.min(vx1 - vx0, vy1 - vy0));
  const t = (turn * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  // Artwork units to picture pixels (y down, so anticlockwise turns the other way), then to the board.
  return compose(map.toBoard, [L * c, -L * s, L * s, L * c, x * map.w, y * map.h]);
}

/** Project the geometry once, with the same minimum stroke for SVGs and generated designs. */
export function artPrint(geo: ArtGeometry, toBoard: Affine, layer: ArtPrint['layer'], hatch: boolean, line: number): ArtPrint {
  const along = (p: number[]) => {
    const out = new Array<number>(p.length);
    for (let i = 0; i < p.length; i += 2) [out[i], out[i + 1]] = apply(toBoard, p[i], p[i + 1]);
    return out;
  };
  const scale = scaleOf(toBoard);
  const shapes = geo.shapes.map((g): BoardArtShape => {
    const pts = g.paths.map(along);
    return {
      rings: g.fill ? pts.filter((p) => p.length >= 6) : [],
      lines: g.stroke ? pts.map((p, i) => (g.closed[i] ? [...p, p[0], p[1]] : p)) : [],
      fill: g.fill,
      stroke: g.stroke,
      width: Math.max(MIN_WIDTH, g.width * scale * line),
    };
  });
  return { layer, hatch, shapes };
}

/**
 * The ground the artwork keeps for itself on a grid over the board: every dark shape grown by
 * the clearance. Parts, traces, vias and lettering stay off it.
 */
export class ArtKeep {
  static readonly RES = 0.25;
  readonly W: number;
  readonly H: number;
  readonly cells: Uint8Array;
  constructor(shapes: BoardArtShape[], readonly hw: number, readonly hh: number, clear: number) {
    const res = ArtKeep.RES;
    const W = (this.W = Math.ceil((hw * 2) / res)), H = (this.H = Math.ceil((hh * 2) / res));
    const cells = (this.cells = new Uint8Array(W * H));
    const filled = new Uint8Array(W * H);
    for (const s of shapes) if (s.fill === 'dark') this.scan(s.rings, filled);
    // Fills grown by the clearance: a disc stamped on every cell at their edge.
    const r = Math.ceil(clear / res);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        if (!filled[k]) continue;
        cells[k] = 1;
        const edge = i === 0 || j === 0 || i === W - 1 || j === H - 1 || !filled[k - 1] || !filled[k + 1] || !filled[k - W] || !filled[k + W];
        if (edge) this.disc(i, j, r);
      }
    // Strokes at their width plus the clearance.
    for (const s of shapes) if (s.stroke === 'dark') for (const l of s.lines) for (let k = 2; k < l.length; k += 2) this.capsule(l[k - 2], l[k - 1], l[k], l[k + 1], s.width / 2 + clear);
  }
  /** Rings filled even-odd on the grid's cell centres. */
  private scan(rings: number[][], out: Uint8Array): void {
    const { W, H, hw, hh } = this, res = ArtKeep.RES;
    let ylo = Infinity, yhi = -Infinity;
    for (const r of rings) for (let k = 1; k < r.length; k += 2) { ylo = Math.min(ylo, r[k]); yhi = Math.max(yhi, r[k]); }
    const j0 = Math.max(0, Math.floor((ylo + hh) / res)), j1 = Math.min(H - 1, Math.ceil((yhi + hh) / res));
    const xs: number[] = [];
    for (let j = j0; j <= j1; j++) {
      const y = -hh + (j + 0.5) * res;
      xs.length = 0;
      for (const r of rings) {
        const n = r.length / 2;
        for (let a = 0, b = n - 1; a < n; b = a++) {
          const ya = r[a * 2 + 1], yb = r[b * 2 + 1];
          if (ya > y === yb > y) continue;
          xs.push(r[a * 2] + ((y - ya) / (yb - ya)) * (r[b * 2] - r[a * 2]));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] + hw) / res - 0.5)), i1 = Math.min(W - 1, Math.floor((xs[k + 1] + hw) / res - 0.5));
        if (i1 >= i0) out.fill(1, j * W + i0, j * W + i1 + 1);
      }
    }
  }
  private disc(ci: number, cj: number, r: number): void {
    const { W, H, cells } = this;
    for (let dj = -r; dj <= r; dj++) {
      const j = cj + dj;
      if (j < 0 || j >= H) continue;
      const span = Math.floor(Math.sqrt(r * r - dj * dj));
      const i0 = Math.max(0, ci - span), i1 = Math.min(W - 1, ci + span);
      if (i1 >= i0) cells.fill(1, j * W + i0, j * W + i1 + 1);
    }
  }
  /** Every cell whose centre lies within `r` of a segment. */
  private capsule(ax: number, ay: number, bx: number, by: number, r: number): void {
    const { W, H, hw, hh, cells } = this, res = ArtKeep.RES;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r + hw) / res)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + r + hw) / res));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - r + hh) / res)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by) + r + hh) / res));
    const dx = bx - ax, dy = by - ay, ll = dx * dx + dy * dy, rr = r * r;
    for (let j = j0; j <= j1; j++) {
      const y = -hh + (j + 0.5) * res;
      for (let i = i0; i <= i1; i++) {
        const x = -hw + (i + 0.5) * res;
        const t = ll > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / ll)) : 0;
        const ex = ax + dx * t - x, ey = ay + dy * t - y;
        if (ex * ex + ey * ey <= rr) cells[j * W + i] = 1;
      }
    }
  }
  /** Whether the artwork keeps a board position. */
  covers(x: number, y: number): boolean {
    const i = Math.floor((x + this.hw) / ArtKeep.RES), j = Math.floor((y + this.hh) / ArtKeep.RES);
    return i >= 0 && j >= 0 && i < this.W && j < this.H && this.cells[j * this.W + i] === 1;
  }
  /** Whether the artwork keeps any of a rectangle of the board. */
  hits(x0: number, y0: number, x1: number, y1: number): boolean {
    const res = ArtKeep.RES;
    const i0 = Math.max(0, Math.floor((x0 + this.hw) / res)), i1 = Math.min(this.W - 1, Math.floor((x1 + this.hw) / res));
    const j0 = Math.max(0, Math.floor((y0 + this.hh) / res)), j1 = Math.min(this.H - 1, Math.floor((y1 + this.hh) / res));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.cells[j * this.W + i]) return true;
    return false;
  }
}
