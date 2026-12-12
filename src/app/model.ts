import { DEFAULT_SETTINGS, EDGE_SIDES, LAYERS, PEN_COUNT, POUR_UNLIMITED, SHEETS, type MotifSettings, type Settings } from '../settings';
import { MOTIFS, MOTIF_VARIATIONS, motifMessage } from '../art-library';
import { PANEL_GAP_MAX, PANELS_MAX, VIEW_ZOOM, VIEWS_MAX } from '../panels';
import { validMasks } from '../image-masks';
import { validPins } from '../image-pins';
import { validExoticTypes, validPartTypes } from '../part-types';
import { validRules } from '../part-rules';
import { DECK_ROLES, GAP_MAX, LINK_KINDS, validDecks } from '../stack';

/** Whether this tab uses the circuit-art review layout. */
export const circuitPreview = () => new URLSearchParams(location.search).get('circuits') === '1';

const STORE = 'isometricpcb:settings';

/** The zoom slider's range: from a board drawn at its real size to eight times it. */
const ZOOM_MIN = 1;
/** Ranges of the pour's shape: corner radius, mm on paper; smallest and largest plane, mm² on paper. */
export const POUR_ROUND_MAX = 10;
const POUR_LEAST_MIN = 2;
const POUR_LEAST_MAX = 2000;
const POUR_MOST_MIN = 100;
const ZOOM_MAX = 8;

export const MONO_INK = '#1b1e23';

/**
 * The settings this browser last used, with a shared link's on top. A link is the seed and
 * every setting that differs from the defaults: `#seed/key=value&…`. Settings a link leaves out
 * are defaults, not whatever this browser last used.
 */
export function loadSettings(): Settings {
  let s: Settings = { ...DEFAULT_SETTINGS, pens: [...DEFAULT_SETTINGS.pens] };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null');
    if (saved && typeof saved === 'object') s = { ...s, ...saved };
  } catch {
    /* storage can be unavailable */
  }
  const parts = location.hash.slice(1).split('/');
  const seed = Number(parts[0]);
  if (parts[0] && Number.isFinite(seed) && seed > 0) {
    s = { ...s, ...shared(DEFAULT_SETTINGS), ...fromQuery(parts.slice(1).join('/')), seed: Math.round(seed), image: s.image, imageName: s.imageName, art: s.art, artName: s.artName };
  }
  return validate(s);
}

const oneOf = <T extends string>(v: unknown, options: readonly T[], def: T): T => (options.includes(v as T) ? (v as T) : def);
const within = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);
const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);

/** Known values only, numbers in range, and an image id that looks like one; anything else is the default. */
export function validate(raw: Settings): Settings {
  const d = DEFAULT_SETTINGS;
  const s: Settings = { ...d };
  for (const k of Object.keys(d) as (keyof Settings)[]) if (k in raw) (s as Record<string, unknown>)[k] = raw[k];
  s.image = typeof s.image === 'string' && /^([0-9a-f]{16})?$/.test(s.image) ? s.image : '';
  s.art = typeof s.art === 'string' && /^([0-9a-f]{16})?$/.test(s.art) ? s.art : '';
  for (const k of ['imageName', 'imageCreator', 'boardName', 'artName'] as const) s[k] = typeof s[k] === 'string' ? s[k].slice(0, 80) : '';
  s.imageFit = oneOf(s.imageFit, ['fill', 'fit'], d.imageFit);
  s.titleMode = oneOf(s.titleMode, ['auto', 'manual', 'hidden'], d.titleMode);
  s.artLayer = oneOf(s.artLayer, ['copper', 'silk'], d.artLayer);
  s.motif = validMotif(s.motif);
  s.traceCorners = oneOf(s.traceCorners, ['angled', 'curved'], d.traceCorners);
  const f = Array.isArray(s.imageFocus) ? s.imageFocus : [];
  s.imageFocus = [within(f[0], 0, 1, 0.5), within(f[1], 0, 1, 0.5)];
  for (const [k, lo, hi] of RANGES) (s as unknown as Record<string, number>)[k] = within(s[k], lo, hi, d[k]);
  for (const k of BOOL_KEYS) s[k] = bool(s[k], d[k]);
  if (!SHEETS[s.sheet]) s.sheet = d.sheet;
  s.panelCols = Math.round(s.panelCols);
  s.panelRows = Math.round(s.panelRows);
  s.panelMode = oneOf(s.panelMode, ['tiles', 'views'], d.panelMode);
  s.views = validViews(s.views);
  s.seed = Number.isInteger(s.seed) && s.seed > 0 ? s.seed : d.seed;
  s.pens = Array.isArray(s.pens) && s.pens.length === PEN_COUNT && s.pens.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ? ([...s.pens] as Settings['pens']) : [...d.pens];
  s.layerPens = Object.fromEntries(Object.entries(s.layerPens ?? {}).filter(([key, value]) => Object.hasOwn(LAYERS, key) && Number.isInteger(value) && value >= 0 && value < PEN_COUNT));
  if (typeof s.background !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.background)) s.background = d.background;
  s.imageMasks = validMasks(s.imageMasks);
  s.imagePins = validPins(s.imagePins);
  s.partsOff = validPartTypes(s.partsOff);
  s.exotics = validExoticTypes(s.exotics);
  s.partRules = validRules(s.partRules);
  s.connectorEdges = Array.isArray(s.connectorEdges) ? EDGE_SIDES.filter((e) => s.connectorEdges.includes(e)) : [...d.connectorEdges];
  s.stacking = oneOf(s.stacking, ['off', 'auto', 'custom'], d.stacking);
  s.stackMost = Math.round(within(s.stackMost, 1, 4, d.stackMost));
  s.stackArrange = oneOf(s.stackArrange, ['tower', 'side', 'either'], d.stackArrange);
  s.stackSize = within(s.stackSize, 0.2, 1, d.stackSize);
  s.stackRoles = Array.isArray(s.stackRoles) ? DECK_ROLES.filter((r) => s.stackRoles.includes(r)) : [...d.stackRoles];
  s.stackLink = s.stackLink === 'auto' ? 'auto' : oneOf(s.stackLink, LINK_KINDS, 'headers');
  s.stackGap = within(s.stackGap, 0, GAP_MAX, d.stackGap);
  if (s.stackGap > 0 && s.stackGap < 1.5) s.stackGap = 1.5;
  s.decks = validDecks(s.decks);
  return s;
}

/** Keep only known motifs and settings. A message the pen cannot spell leaves the generated caption in place. */
function validMotif(raw: unknown): MotifSettings {
  const d = DEFAULT_SETTINGS.motif;
  const m = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    mode: oneOf(m.mode, ['off', 'auto', 'manual'], d.mode),
    id: oneOf(m.id, MOTIFS.map((art) => art.id), d.id),
    variation: Math.round(within(m.variation, 0, MOTIF_VARIATIONS - 1, d.variation)),
    message: motifMessage(m.message),
    x: within(m.x, 0, 1, d.x),
    y: within(m.y, 0, 1, d.y),
    size: within(m.size, 0.05, 1.5, d.size),
    turn: within(m.turn, -180, 180, d.turn),
    layer: oneOf(m.layer, ['silk', 'copper'], d.layer),
    line: within(m.line, 0.25, 4, d.line),
  };
}

/** Views in range, at least one and at most `VIEWS_MAX`; anything else is the default. */
function validViews(raw: unknown): Settings['views'] {
  const d = DEFAULT_SETTINGS.views;
  if (!Array.isArray(raw) || !raw.length) return d.map((v) => ({ ...v }));
  return raw.slice(0, VIEWS_MAX).map((v, i) => {
    const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    const def = d[Math.min(i, d.length - 1)];
    return { x: within(o.x, 0, 1, def.x), y: within(o.y, 0, 1, def.y), zoom: within(o.zoom, VIEW_ZOOM[0], VIEW_ZOOM[1], def.zoom) };
  });
}

/** Each number setting's range. */
const RANGES: [NumberKey | 'margin' | 'panelCols' | 'panelRows' | 'panelGap' | 'cornerRadius', number, number][] = [
  ['imageLight', -1, 1], ['imageContrast', 0.5, 2], ['imageColour', 0, 1], ['imageHatching', 0, 1], ['imageHighlight', 0, 1], ['likeness', 0, 1],
  ['titleX', 0, 1], ['titleY', 0, 1], ['titleHeight', 1.6, 6],
  ['artX', 0, 1], ['artY', 0, 1], ['artSize', 0.05, 1.5], ['artTurn', -180, 180], ['artLine', 0.25, 4],
  ['zoom', ZOOM_MIN, ZOOM_MAX], ['bearing', 0, 359], ['tilt', 15, 80], ['heightScale', 0.25, 3], ['cornerRadius', 0, 10],
  ['era', 0, 1], ['density', -1, 1], ['smallParts', 0, 2], ['mediumParts', 0, 2], ['largeParts', 0, 2], ['routing', 0, 12], ['contours', 0, 1], ['buses', 0, 1], ['traceWidth', 0.5, 2], ['bundling', 0, 1], ['meanders', 0, 1], ['blockSize', 0.5, 2], ['mixBare', -1, 1], ['mixPour', -1, 1], ['mixTraces', -1, 1], ['mixPassives', -1, 1], ['mixLogic', -1, 1], ['mixCore', -1, 1], ['mixPower', -1, 1], ['alignment', -1, 1], ['repetition', 0, 1], ['spacing', 0.7, 1.5], ['techGroups', 0, 1], ['connectors', 0, 2], ['sizeTone', 0, 1], ['care', 0, 1], ['subCircuits', 0, 1], ['pourForm', 0, 1], ['pourRound', 0, POUR_ROUND_MAX], ['pourLeast', POUR_LEAST_MIN, POUR_LEAST_MAX], ['pourMost', POUR_MOST_MIN, POUR_UNLIMITED], ['detail', 0.25, 2], ['humanize', 0, 1],
  ['margin', 0, 60], ['panelCols', 1, PANELS_MAX], ['panelRows', 1, PANELS_MAX], ['panelGap', 0, PANEL_GAP_MAX],
  ['sunAngle', 0, 359], ['sunHeight', 10, 80], ['penWidth', 0.1, 2], ['speed', 5, 200],
];

/** Keep settings in this browser and in the address, so a link shares the drawing. */
export function persist(set: Settings): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(set));
  } catch {
    /* ignore */
  }
  history.replaceState(null, '', `#${set.seed}/${toQuery(set)}`);
}

/** Every setting back to its default, with the same image. */
export function defaultsAt(set: Settings): Settings {
  return { ...structuredClone(DEFAULT_SETTINGS), image: set.image, imageName: set.imageName, art: set.art, artName: set.artName };
}

/** Whether anything but the image and artwork differs from the defaults. */
export function isDefault(set: Settings): boolean {
  const d = defaultsAt(set);
  return toQuery(set) === toQuery(d) && set.seed === d.seed && set.speed === d.speed;
}

/** Keys that belong to this machine or the picture rather than the drawing, or that the path carries. */
const UNSHARED = new Set<keyof Settings>(['image', 'imageName', 'art', 'artName', 'seed', 'speed']);
const SHARED = (Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]).filter((k) => !UNSHARED.has(k));
const JSON_KEYS = new Set<keyof Settings>(['imageMasks', 'imagePins', 'motif', 'partRules', 'views', 'decks']);

function shared(set: Settings): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const k of SHARED) {
    const v = set[k];
    out[k] = Array.isArray(v) ? [...v] : v && typeof v === 'object' ? { ...v } : v;
  }
  return out as Partial<Settings>;
}

// Readable in the address bar: these are safe in a URL fragment.
const esc = (v: string) => encodeURIComponent(v).replace(/%2C/g, ',').replace(/%3A/g, ':');

function encodeValue(k: keyof Settings, v: Settings[keyof Settings]): string {
  // Leave an inactive custom message out of shared links.
  if (k === 'motif') {
    const { mode } = v as MotifSettings;
    if (mode !== 'manual') return esc(JSON.stringify({ mode }));
  }
  if (k === 'pens') return (v as string[]).map((c) => c.replace('#', '')).join(',');
  if (k === 'imageFocus') return (v as number[]).map((n) => Number(n.toFixed(4))).join(',');
  if (k === 'background') return (v as string).replace('#', '');
  if (k === 'partsOff' || k === 'exotics' || k === 'connectorEdges' || k === 'stackRoles') return (v as string[]).join(',');
  if (k === 'layerPens') return Object.entries(v as object).map(([l, p]) => `${l}:${p}`).join(',');
  // Structured settings as JSON, numbers to four places.
  if (JSON_KEYS.has(k)) {
    if (Array.isArray(v) && !v.length) return '';
    return esc(JSON.stringify(v, (_, x) => (typeof x === 'number' ? Number(x.toFixed(4)) : x)));
  }
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return String(Number(v.toFixed(4)));
  return esc(String(v));
}

/** The settings that differ from the defaults, as `key=value&…`. */
function toQuery(set: Settings): string {
  const out: string[] = [];
  for (const k of SHARED) {
    const v = encodeValue(k, set[k]);
    if (v !== encodeValue(k, DEFAULT_SETTINGS[k])) out.push(`${k}=${v}`);
  }
  return out.join('&');
}

/** Read `toQuery()` back. Unknown keys and values of the wrong kind are dropped; `validate()` does the rest. */
function fromQuery(query: string): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const pair of query.split('&')) {
    const at = pair.indexOf('=');
    if (at < 1) continue;
    const k = pair.slice(0, at) as keyof Settings;
    if (!SHARED.includes(k)) continue;
    let text: string;
    try {
      text = decodeURIComponent(pair.slice(at + 1));
    } catch {
      continue;
    }
    const def = DEFAULT_SETTINGS[k];
    if (k === 'pens') out.pens = text.split(',').map((c) => `#${c}`);
    else if (k === 'background') out.background = `#${text}`;
    else if (k === 'imageFocus') out.imageFocus = text.split(',').map(Number);
    else if (k === 'partsOff') out.partsOff = text ? text.split(',') as Settings['partsOff'] : [];
    else if (k === 'exotics') out.exotics = text ? text.split(',') as Settings['exotics'] : [];
    else if (k === 'connectorEdges') out.connectorEdges = text ? text.split(',') as Settings['connectorEdges'] : [];
    else if (k === 'stackRoles') out.stackRoles = text ? text.split(',') as Settings['stackRoles'] : [];
    else if (JSON_KEYS.has(k)) {
      try {
        out[k] = text ? JSON.parse(text) : [];
      } catch {
        /* a link cut short: validate() keeps the defaults */
      }
    }
    else if (k === 'layerPens') {
      const map: Record<string, number> = {};
      for (const item of text.split(',')) {
        const i = item.lastIndexOf(':');
        if (i > 0) map[item.slice(0, i)] = Number(item.slice(i + 1));
      }
      out.layerPens = map;
    } else if (typeof def === 'boolean') {
      if (text === '1' || text === '0') out[k] = text === '1';
    } else if (typeof def === 'number') {
      const n = Number(text);
      if (text !== '' && Number.isFinite(n)) out[k] = n;
    } else if (typeof def === 'string') out[k] = text;
  }
  return out as Partial<Settings>;
}

/** Restore a shared picture with its saved crop, or centre a newly chosen one. */
export function selectPicture(set: Settings, pic: { id: string; name: string }): Settings {
  return pic.id === set.image ? set : { ...set, image: pic.id, imageName: pic.name, imageFocus: [0.5, 0.5] };
}

/** Two significant figures, so a value read off a log dial is a round one. */
const twoFigures = (v: number) => {
  const unit = 10 ** (Math.floor(Math.log10(v)) - 1);
  return Math.round(v / unit) * unit;
};

/** Settings on a logarithmic dial, 0 to 1000, between their least and most, each with how a value read off it is rounded. */
const LOG_DIALS: Partial<Record<NumberKey, [number, number, (v: number) => number]>> = {
  zoom: [ZOOM_MIN, ZOOM_MAX, (v) => Math.round(v * 20) / 20],
  pourLeast: [POUR_LEAST_MIN, POUR_LEAST_MAX, twoFigures],
  pourMost: [POUR_MOST_MIN, POUR_UNLIMITED, twoFigures],
};

/** A setting's value as its slider's position. */
export function toSlider(name: NumberKey, v: number): number {
  const d = LOG_DIALS[name];
  return d ? Math.round((Math.log(v / d[0]) / Math.log(d[1] / d[0])) * 1000) : v;
}
/** A slider's position as its setting's value. */
export function fromSlider(name: NumberKey, v: number): number {
  const d = LOG_DIALS[name];
  return d ? d[2](d[0] * (d[1] / d[0]) ** (v / 1000)) : v;
}

export type NumberKey = 'titleX' | 'titleY' | 'titleHeight' | 'artX' | 'artY' | 'artSize' | 'artTurn' | 'artLine' | 'imageLight' | 'imageContrast' | 'imageColour' | 'imageHatching' | 'imageHighlight' | 'likeness' | 'zoom' | 'bearing' | 'tilt' | 'heightScale' | 'era' | 'density' | 'smallParts' | 'mediumParts' | 'largeParts' | 'routing' | 'contours' | 'buses' | 'traceWidth' | 'bundling' | 'meanders' | 'blockSize' | 'mixBare' | 'mixPour' | 'mixTraces' | 'mixPassives' | 'mixLogic' | 'mixCore' | 'mixPower' | 'alignment' | 'repetition' | 'spacing' | 'techGroups' | 'connectors' | 'sizeTone' | 'care' | 'subCircuits' | 'pourForm' | 'pourRound' | 'pourLeast' | 'pourMost' | 'detail' | 'humanize' | 'sunAngle' | 'sunHeight' | 'margin' | 'panelGap' | 'penWidth' | 'speed' | 'cornerRadius' | 'stackMost' | 'stackSize' | 'stackGap';
export type BoolKey = 'artFill' | 'imagePreserveSpace' | 'boardEdge' | 'pour' | 'silkscreen' | 'designators' | 'heatsinks' | 'mountingHoles' | 'leads' | 'topHatch' | 'teardrops' | 'shadows' | 'shadeWalls' | 'frame' | 'marginalia' | 'mono' | 'customLayerPens' | 'customBackground';
const BOOL_KEYS: (BoolKey | 'landscape')[] = ['artFill', 'imagePreserveSpace', 'boardEdge', 'pour', 'silkscreen', 'designators', 'heatsinks', 'mountingHoles', 'leads', 'topHatch', 'teardrops', 'shadows', 'shadeWalls', 'frame', 'marginalia', 'mono', 'customLayerPens', 'customBackground', 'landscape'];

const percent = (v: number) => `${Math.round(v * 100)}%`;
/** A block-mix dial: none at the bottom, the picture's own choice in the middle. */
const mix = (v: number) => (v <= -1 ? 'None' : v === 0 ? 'From the image' : `${v > 0 ? '+' : '−'}${percent(Math.abs(v))}`);
/** An area on paper, mm² below a square centimetre and cm² from there. */
const area = (v: number) => (v < 100 ? `${Math.round(v)} mm²` : `${Number((v / 100).toFixed(v < 1000 ? 1 : 0))} cm²`);

export const FORMAT: Record<NumberKey, (v: number) => string> = {
  stackMost: (v) => `${Math.round(v)}`,
  stackSize: percent,
  stackGap: (v) => (v === 0 ? 'Usual' : `${num(v)} mm`),
  titleX: percent,
  titleY: percent,
  titleHeight: (v) => `${num(v)} mm`,
  artX: percent,
  artY: percent,
  artSize: percent,
  artTurn: (v) => `${Math.round(v)}°`,
  artLine: (v) => `${v.toFixed(2)}×`,
  imageLight: (v) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)),
  imageContrast: (v) => `${v.toFixed(2)}×`,
  imageColour: percent,
  imageHatching: percent,
  imageHighlight: (v) => (v === 1 ? 'Transparency only' : percent(v)),
  likeness: percent,
  zoom: (v) => (v >= 1 ? `${Number(v.toFixed(2))}:1` : `1:${Number((1 / v).toFixed(2))}`),
  bearing: (v) => `${Math.round(v)}°`,
  tilt: (v) => `${Math.round(v)}°`,
  heightScale: (v) => `${v.toFixed(2)}×`,
  era: (v) => (v === 0 ? 'Surface mount' : v === 1 ? 'Through-hole' : `${percent(v)} through-hole`),
  density: (v) => (v === 0 ? 'Normal' : `${percent(Math.abs(v))} ${v < 0 ? 'sparser' : 'denser'}`),
  smallParts: percent,
  mediumParts: percent,
  largeParts: percent,
  routing: percent,
  contours: percent,
  buses: percent,
  traceWidth: (v) => `${v.toFixed(2)}×`,
  bundling: percent,
  meanders: percent,
  blockSize: (v) => `${v.toFixed(2)}×`,
  mixBare: mix,
  mixPour: mix,
  mixTraces: mix,
  mixPassives: mix,
  mixLogic: mix,
  mixCore: mix,
  mixPower: mix,
  alignment: (v) => (v <= -1 ? 'One turn per board' : v <= -0.5 ? 'One turn per block' : v === 0 ? 'Mixed' : v >= 1 ? 'Follows the image' : v < 0 ? `${percent(-v)} tidy` : `${percent(v)} follows the image`),
  repetition: percent,
  spacing: (v) => `${v.toFixed(2)}×`,
  techGroups: (v) => (v === 0 ? 'Scattered' : v === 1 ? 'Whole sections' : `${percent(v)} grouped`),
  connectors: (v) => (v === 0 ? 'None' : `${v.toFixed(2)}×`),
  sizeTone: percent,
  care: (v) => (v === 0 ? 'First fit' : percent(v)),
  subCircuits: (v) => (v === 0 ? 'None' : percent(v)),
  pourForm: (v) => (v === 0 ? 'Organic' : v === 1 ? '45° and 90° only' : `${percent(v)} angular`),
  pourRound: (v) => (v === 0 ? 'Sharp' : `${v.toFixed(1)} mm`),
  pourLeast: area,
  pourMost: (v) => (v >= POUR_UNLIMITED ? 'No limit' : area(v)),
  detail: (v) => `${v.toFixed(2)}×`,
  humanize: percent,
  sunAngle: (v) => `${Math.round(v)}°`,
  sunHeight: (v) => `${Math.round(v)}°`,
  margin: (v) => `${Math.round(v)} mm`,
  panelGap: (v) => `${Math.round(v)} mm`,
  penWidth: (v) => `${v.toFixed(2)} mm`,
  speed: (v) => `${Math.round(v)} mm/s`,
  cornerRadius: (v) => `${v.toFixed(1)} mm`,
};

export function minutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export const metres = (mm: number) => `${(mm / 1000).toFixed(1)} m`;
export const num = (n: number) => n.toLocaleString('en');

export function slug(text: string): string {
  return (
    text
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'board'
  );
}
