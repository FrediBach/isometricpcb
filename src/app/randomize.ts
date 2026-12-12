import { fromSlider, POUR_ROUND_MAX, type BoolKey, type NumberKey } from './model';
import type { Settings } from '../settings';

/** Drawing controls and their dial ranges, shared by the panel and the randomizer. */
export const drawingDials = {
  imageLight: { min: -1, max: 1, step: 0.05 },
  imageContrast: { min: 0.5, max: 2, step: 0.05 },
  imageColour: { min: 0, max: 1, step: 0.01 },
  likeness: { min: 0, max: 1, step: 0.01 },
  imageHatching: { min: 0, max: 1, step: 0.01 },
  imageHighlight: { min: 0, max: 1, step: 0.01 },
  zoom: { min: 0, max: 1000, step: 1 },
  bearing: { min: 0, max: 359, step: 1 },
  tilt: { min: 20, max: 70, step: 1 },
  cornerRadius: { min: 0, max: 10, step: 0.5 },
  era: { min: 0, max: 1, step: 0.01 },
  density: { min: -1, max: 1, step: 0.01 },
  blockSize: { min: 0.5, max: 2, step: 0.01 },
  alignment: { min: -1, max: 1, step: 0.01 },
  repetition: { min: 0, max: 1, step: 0.01 },
  spacing: { min: 0.7, max: 1.5, step: 0.01 },
  techGroups: { min: 0, max: 1, step: 0.01 },
  connectors: { min: 0, max: 2, step: 0.05 },
  sizeTone: { min: 0, max: 1, step: 0.01 },
  care: { min: 0, max: 1, step: 0.01 },
  subCircuits: { min: 0, max: 1, step: 0.01 },
  smallParts: { min: 0, max: 2, step: 0.05 },
  mediumParts: { min: 0, max: 2, step: 0.05 },
  largeParts: { min: 0, max: 2, step: 0.05 },
  heightScale: { min: 0.25, max: 3, step: 0.05 },
  routing: { min: 0, max: 12, step: 0.01 },
  traceWidth: { min: 0.5, max: 2, step: 0.05 },
  contours: { min: 0, max: 1, step: 0.01 },
  buses: { min: 0, max: 1, step: 0.01 },
  bundling: { min: 0, max: 1, step: 0.01 },
  meanders: { min: 0, max: 1, step: 0.01 },
  pourForm: { min: 0, max: 1, step: 0.01 },
  pourRound: { min: 0, max: POUR_ROUND_MAX, step: 0.1 },
  pourLeast: { min: 0, max: 1000, step: 1 },
  pourMost: { min: 0, max: 1000, step: 1 },
  detail: { min: 0.25, max: 2, step: 0.05 },
  humanize: { min: 0, max: 1, step: 0.01 },
  sunAngle: { min: 0, max: 359, step: 1 },
  sunHeight: { min: 12, max: 75, step: 1 },
} satisfies Partial<Record<NumberKey, { min: number; max: number; step: number }>>;

const switches = ['imagePreserveSpace', 'boardEdge', 'mountingHoles', 'teardrops', 'pour', 'leads', 'heatsinks', 'topHatch', 'silkscreen', 'designators', 'shadows', 'shadeWalls'] as const satisfies readonly BoolKey[];

export type RandomField = keyof typeof drawingDials | typeof switches[number] | 'seed' | 'traceCorners';
const dialKeys = Object.keys(drawingDials) as (keyof typeof drawingDials)[];
export const randomFields: readonly RandomField[] = [...dialKeys, ...switches, 'seed', 'traceCorners'];

/** Roll all unlocked drawing settings together, including controls in folded sections. */
export function randomize(set: Settings, locks: ReadonlySet<RandomField>, roll = Math.random): Settings {
  const next = { ...set };
  for (const key of dialKeys) {
    if (locks.has(key)) continue;
    const { min, max, step } = drawingDials[key];
    const tick = Math.floor(roll() * (1 + Math.round((max - min) / step)));
    next[key] = fromSlider(key, Number((min + step * tick).toFixed(4)));
  }
  for (const key of switches) {
    if (!locks.has(key)) next[key] = roll() < 0.5;
  }
  if (!locks.has('seed')) next.seed = 1 + Math.floor(roll() * 99999);
  if (!locks.has('traceCorners')) next.traceCorners = roll() < 0.5 ? 'angled' : 'curved';
  return next;
}

const LOCK_STORE = 'isometricpcb:random-locks';

/** Restore the randomizer preferences this browser knows about. */
export function loadLocks(): Set<RandomField> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LOCK_STORE) ?? '[]');
    if (Array.isArray(saved)) {
      const stored = new Set(saved);
      return new Set(randomFields.filter((key) => stored.has(key)));
    }
  } catch { /* Storage can be unavailable. */ }
  return new Set();
}

/** Keep locks local to the browser, independently of shared drawing settings. */
export function saveLocks(locks: ReadonlySet<RandomField>) {
  try { localStorage.setItem(LOCK_STORE, JSON.stringify([...locks])); }
  catch { /* Locks still work for this session. */ }
}
