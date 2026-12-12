import { FORMAT, type NumberKey } from './model';
import { MOTIFS } from '../art-library';
import { PALETTES } from '../palettes';
import { SHEETS, type MotifSettings, type Settings } from '../settings';

/** Each setting's name as the panel gives it, for lists of what changed. */
export const SETTING_LABELS: Record<keyof Settings, string> = {
  image: 'Source image',
  imageName: 'Image name',
  imageCreator: 'Credit',
  imageFit: 'Image fit',
  imageFocus: 'Crop',
  imageLight: 'Brightness',
  imageContrast: 'Contrast',
  imageColour: 'Colour matching',
  imageHatching: 'Image-driven hatching',
  imagePreserveSpace: 'Preserve empty space',
  imageHighlight: 'Highlight cutoff',
  likeness: 'Image likeness',
  imageMasks: 'Image masks',
  imagePins: 'Placement pins',
  art: 'Board artwork',
  artName: 'Artwork name',
  artLayer: 'Art layer',
  artX: 'Artwork from left',
  artY: 'Artwork from top',
  artSize: 'Artwork size',
  artTurn: 'Artwork rotation',
  artLine: 'Artwork stroke width',
  artFill: 'Hatch filled shapes',
  motif: 'Generative art',
  boardName: 'Board name',
  titleMode: 'Title placement',
  titleX: 'Title from left edge',
  titleY: 'Title from far edge',
  titleHeight: 'Letter height',
  zoom: 'Drawing scale',
  bearing: 'Rotation',
  tilt: 'View angle',
  heightScale: 'Part height',
  boardEdge: 'Whole board',
  cornerRadius: 'Corner radius',
  era: 'Component technology',
  density: 'Part density',
  smallParts: 'Small parts',
  mediumParts: 'Medium parts',
  largeParts: 'Large parts',
  partsOff: 'Standard types',
  exotics: 'Exotic types',
  partRules: 'Component rules',
  routing: 'Routing amount',
  contours: 'Follow image lines',
  buses: 'Bus fan-out',
  traceCorners: 'Trace corners',
  traceWidth: 'Trace width',
  bundling: 'Trace bundling',
  meanders: 'Length tuning',
  teardrops: 'Teardrop joins',
  blockSize: 'Block size',
  mixBare: 'Bare board share',
  mixPour: 'Ground pour share',
  mixTraces: 'Routing share',
  mixPassives: 'Passives share',
  mixLogic: 'Logic share',
  mixCore: 'Processor share',
  mixPower: 'Power share',
  alignment: 'Alignment',
  repetition: 'Repetition',
  spacing: 'Spacing',
  techGroups: 'Technology grouping',
  connectors: 'Connectors',
  connectorEdges: 'Connector edges',
  sizeTone: 'Size follows tone',
  care: 'Placement care',
  subCircuits: 'Sub-circuits',
  stacking: 'Stacking',
  stackMost: 'Most decks',
  stackArrange: 'Arrangement',
  stackSize: 'Deck size',
  stackRoles: 'Deck functions',
  stackLink: 'Deck link',
  stackGap: 'Deck gap',
  decks: 'Decks',
  pour: 'Ground pour',
  pourForm: 'Plane shape',
  pourRound: 'Pour corner radius',
  pourLeast: 'Smallest plane',
  pourMost: 'Largest plane',
  silkscreen: 'Silkscreen',
  designators: 'Component labels',
  heatsinks: 'Heat sinks',
  mountingHoles: 'Mounting holes',
  leads: 'Leads and pins',
  topHatch: 'Hatch package tops',
  detail: 'Drawing detail',
  humanize: 'Hand-drawn lines',
  sheet: 'Paper size',
  landscape: 'Orientation',
  margin: 'Margin',
  frame: 'Frame line',
  marginalia: 'Margin notes',
  panelCols: 'Sheets across',
  panelRows: 'Sheets down',
  panelGap: 'Gap between sheets',
  panelMode: 'Sheet arrangement',
  views: 'Views',
  shadows: 'Cast shadows',
  sunAngle: 'Sun direction',
  sunHeight: 'Sun height',
  shadeWalls: 'Shade sides',
  pens: 'Pens',
  customLayerPens: 'Assign pens by feature',
  layerPens: 'Pen assignments',
  customBackground: 'SVG background',
  background: 'Background colour',
  penWidth: 'Pen width',
  mono: 'One black pen',
  speed: 'Plot speed',
  seed: 'Seed',
};

/** One setting that differs between two drawings, with both values as the panel would show them. */
export type SettingChange = { key: keyof Settings; label: string; before: string; after: string };

/** Keys a change list leaves out, because another entry already says it. */
const FOLDED = new Set<keyof Settings>(['imageName', 'artName']);

const count = (n: number, one: string, many = `${one}s`) => `${n === 0 ? 'No' : n} ${n === 1 ? one : many}`;

/** Name the chosen artwork, or show what changed within the same design. */
function motifDescription(m: MotifSettings, other: MotifSettings): string {
  if (m.mode === 'off') return 'Off';
  if (m.mode === 'auto') return 'Automatic';
  if (other.mode !== m.mode || m.id !== other.id || m.variation !== other.variation) {
    return `${MOTIFS.find((art) => art.id === m.id)?.name} · ${m.variation + 1}`;
  }
  const changes: string[] = [];
  if (m.message !== other.message) changes.push(m.message || 'Generated caption');
  if (m.layer !== other.layer) changes.push(m.layer === 'silk' ? 'Silkscreen' : 'Copper');
  if (m.x !== other.x || m.y !== other.y) changes.push(`(${FORMAT.artX(m.x)}, ${FORMAT.artY(m.y)})`);
  if (m.size !== other.size) changes.push(FORMAT.artSize(m.size));
  if (m.turn !== other.turn) changes.push(FORMAT.artTurn(m.turn));
  if (m.line !== other.line) changes.push(FORMAT.artLine(m.line));
  return changes.join(' · ');
}

/** A setting's value in words. */
function describe(key: keyof Settings, set: Settings, other: Settings): string {
  const v = set[key];
  if (key in FORMAT) return FORMAT[key as NumberKey](v as number);
  switch (key) {
    case 'image': return set.image ? set.imageName || 'Untitled image' : 'None';
    case 'art': return set.art ? set.artName || 'Untitled artwork' : 'None';
    case 'motif': return motifDescription(set.motif, other.motif);
    case 'imageFit': return set.imageFit === 'fill' ? 'Fill area' : 'Fit whole image';
    case 'imageFocus': return set.imageFocus.map((f) => `${Math.round(f * 100)}%`).join(', ');
    case 'imageMasks': return count(set.imageMasks.length, 'mask');
    case 'imagePins': return count(set.imagePins.length, 'pin');
    case 'partRules': return count(set.partRules.length, 'rule');
    case 'partsOff': return set.partsOff.length ? `${set.partsOff.length} off` : 'All on';
    case 'exotics': return set.exotics.length ? `${set.exotics.length} on` : 'None';
    case 'connectorEdges': return set.connectorEdges.length === 4 ? 'All edges' : set.connectorEdges.length ? set.connectorEdges.map((e) => e[0].toUpperCase() + e.slice(1)).join(', ') : 'None';
    case 'layerPens': return count(Object.keys(set.layerPens).length, 'assignment');
    case 'views': return count(set.views.length, 'view');
    case 'artLayer': return set.artLayer === 'copper' ? 'Copper' : 'Silkscreen';
    case 'titleMode': return { auto: 'Automatic', manual: 'Manual', hidden: 'Hidden' }[set.titleMode];
    case 'traceCorners': return set.traceCorners === 'angled' ? 'Angled' : 'Curved';
    case 'sheet': return SHEETS[set.sheet]?.label ?? set.sheet;
    case 'landscape': return set.landscape ? 'Landscape' : 'Portrait';
    case 'panelMode': return set.panelMode === 'tiles' ? 'Tile one drawing' : 'Separate views';
    case 'pens': return PALETTES.find((p) => p.pens.every((c, i) => c.toLowerCase() === set.pens[i].toLowerCase()))?.name ?? 'Custom';
    case 'panelCols': case 'panelRows': case 'seed': return String(v);
  }
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (typeof v === 'string') return v || '—';
  return JSON.stringify(v);
}

/** Whether a setting has the same value in both. */
function same(key: keyof Settings, a: Settings, b: Settings): boolean {
  if (key === 'image' || key === 'art') return a[key] === b[key];
  if (key === 'motif') {
    if (a.motif.mode !== 'manual') return a.motif.mode === b.motif.mode;
    return (Object.keys(a.motif) as (keyof MotifSettings)[]).every((k) => a.motif[k] === b.motif[k]);
  }
  return JSON.stringify(a[key]) === JSON.stringify(b[key]);
}

/**
 * The settings that differ from `before` to `after`, in the panel's order. Where two values read
 * the same in words (two lists of masks of the same length), the later one reads "Edited".
 */
export function settingChanges(before: Settings, after: Settings): SettingChange[] {
  const out: SettingChange[] = [];
  for (const key of Object.keys(SETTING_LABELS) as (keyof Settings)[]) {
    if (FOLDED.has(key) || same(key, before, after)) continue;
    const a = describe(key, before, after);
    let b = describe(key, after, before);
    if (a === b) b = key === 'image' || key === 'art' ? `${b} (another)` : 'Edited';
    out.push({ key, label: SETTING_LABELS[key], before: a, after: b });
  }
  return out;
}
