/**
 * How light each zone comes out on paper, as image tone (0 the darkest a board gets, 1 bare
 * paper), at its emptiest (`light`, fill 0) and fullest (`dark`, fill 1), by zoom. Measured by
 * the calibration lab (`npm run calibrate -- --write`) with the reference pens on white paper,
 * Detail 1, a 0.35 mm pen and the default view; zoning matches the image against these.
 */
import type { Zone } from './board';

export type Material = { light: number; dark: number };

/** Zooms measured, and each zone's tone range at each. */
export const MATERIALS: { zoom: number; zones: Record<Zone, Material> }[] = [
  {
    zoom: 1,
    zones: {
      bare: { light: 0.996, dark: 0.996 },
      pour: { light: 0.659, dark: 0.085 },
      traces: { light: 0.888, dark: 0.784 },
      passives: { light: 0.902, dark: 0.359 },
      logic: { light: 0.923, dark: 0.099 },
      core: { light: 0.908, dark: 0.104 },
      power: { light: 0.272, dark: 0.189 },
    },
  },
  {
    zoom: 1.5,
    zones: {
      bare: { light: 0.994, dark: 0.994 },
      pour: { light: 0.723, dark: 0.101 },
      traces: { light: 0.923, dark: 0.852 },
      passives: { light: 0.906, dark: 0.431 },
      logic: { light: 0.912, dark: 0.024 },
      core: { light: 0.864, dark: 0.065 },
      power: { light: 0.409, dark: 0.298 },
    },
  },
  {
    zoom: 2,
    zones: {
      bare: { light: 0.991, dark: 0.991 },
      pour: { light: 0.746, dark: 0.143 },
      traces: { light: 0.932, dark: 0.849 },
      passives: { light: 0.926, dark: 0.51 },
      logic: { light: 0.935, dark: 0.075 },
      core: { light: 0.82, dark: 0.169 },
      power: { light: 0.489, dark: 0.335 },
    },
  },
  {
    zoom: 3,
    zones: {
      bare: { light: 0.986, dark: 0.986 },
      pour: { light: 0.765, dark: 0.212 },
      traces: { light: 0.948, dark: 0.845 },
      passives: { light: 0.922, dark: 0.6 },
      logic: { light: 0.934, dark: 0.291 },
      core: { light: 0.702, dark: 0.393 },
      power: { light: 0.542, dark: 0.391 },
    },
  },
  {
    zoom: 4.5,
    zones: {
      bare: { light: 0.975, dark: 0.975 },
      pour: { light: 0.78, dark: 0.253 },
      traces: { light: 0.937, dark: 0.729 },
      passives: { light: 0.935, dark: 0.694 },
      logic: { light: 0.835, dark: 0.406 },
      core: { light: 0.625, dark: 0.534 },
      power: { light: 0.61, dark: 0.485 },
    },
  },
  {
    zoom: 6,
    zones: {
      bare: { light: 0.968, dark: 0.968 },
      pour: { light: 0.772, dark: 0.284 },
      traces: { light: 0.921, dark: 0.775 },
      passives: { light: 0.944, dark: 0.699 },
      logic: { light: 0.747, dark: 0.479 },
      core: { light: 0.725, dark: 0.517 },
      power: { light: 0.603, dark: 0.486 },
    },
  },
  {
    zoom: 9,
    zones: {
      bare: { light: 0.962, dark: 0.962 },
      pour: { light: 0.799, dark: 0.338 },
      traces: { light: 1, dark: 0.842 },
      passives: { light: 0.923, dark: 0.736 },
      logic: { light: 0.724, dark: 0.556 },
      core: { light: 0.878, dark: 0.616 },
      power: { light: 0.73, dark: 0.491 },
    },
  },
];

/** Zone tone with the finishing copper hidden, measured by the calibration lab. */
export const STRUCTURE: typeof MATERIALS = [
  {
    zoom: 1,
    zones: {
      bare: { light: 0.996, dark: 0.996 },
      pour: { light: 0.956, dark: 0.655 },
      traces: { light: 0.888, dark: 0.784 },
      passives: { light: 0.902, dark: 0.359 },
      logic: { light: 0.923, dark: 0.256 },
      core: { light: 0.908, dark: 0.246 },
      power: { light: 0.272, dark: 0.281 },
    },
  },
  {
    zoom: 1.5,
    zones: {
      bare: { light: 0.994, dark: 0.994 },
      pour: { light: 0.967, dark: 0.711 },
      traces: { light: 0.923, dark: 0.852 },
      passives: { light: 0.906, dark: 0.431 },
      logic: { light: 0.912, dark: 0.333 },
      core: { light: 0.864, dark: 0.324 },
      power: { light: 0.409, dark: 0.384 },
    },
  },
  {
    zoom: 2,
    zones: {
      bare: { light: 0.991, dark: 0.991 },
      pour: { light: 0.971, dark: 0.771 },
      traces: { light: 0.932, dark: 0.849 },
      passives: { light: 0.926, dark: 0.51 },
      logic: { light: 0.935, dark: 0.401 },
      core: { light: 0.82, dark: 0.397 },
      power: { light: 0.489, dark: 0.446 },
    },
  },
  {
    zoom: 3,
    zones: {
      bare: { light: 0.986, dark: 0.986 },
      pour: { light: 0.976, dark: 0.811 },
      traces: { light: 0.948, dark: 0.845 },
      passives: { light: 0.922, dark: 0.6 },
      logic: { light: 0.934, dark: 0.505 },
      core: { light: 0.702, dark: 0.504 },
      power: { light: 0.542, dark: 0.487 },
    },
  },
  {
    zoom: 4.5,
    zones: {
      bare: { light: 0.975, dark: 0.975 },
      pour: { light: 0.982, dark: 0.835 },
      traces: { light: 0.937, dark: 0.729 },
      passives: { light: 0.935, dark: 0.694 },
      logic: { light: 0.835, dark: 0.586 },
      core: { light: 0.625, dark: 0.56 },
      power: { light: 0.61, dark: 0.552 },
    },
  },
  {
    zoom: 6,
    zones: {
      bare: { light: 0.968, dark: 0.968 },
      pour: { light: 0.958, dark: 0.825 },
      traces: { light: 0.921, dark: 0.775 },
      passives: { light: 0.944, dark: 0.699 },
      logic: { light: 0.747, dark: 0.587 },
      core: { light: 0.725, dark: 0.518 },
      power: { light: 0.603, dark: 0.518 },
    },
  },
  {
    zoom: 9,
    zones: {
      bare: { light: 0.962, dark: 0.962 },
      pour: { light: 0.991, dark: 0.872 },
      traces: { light: 1, dark: 0.842 },
      passives: { light: 0.923, dark: 0.736 },
      logic: { light: 0.724, dark: 0.72 },
      core: { light: 0.878, dark: 0.722 },
      power: { light: 0.73, dark: 0.54 },
    },
  },
];

/** Each zone's tone range at a zoom, between the measured zooms on a log scale. */
export function materials(zoom: number, circuits = false): Record<Zone, Material> {
  const rows = circuits && STRUCTURE.length ? STRUCTURE : MATERIALS;
  if (zoom <= rows[0].zoom) return rows[0].zones;
  if (zoom >= rows[rows.length - 1].zoom) return rows[rows.length - 1].zones;
  const i = rows.findIndex((r) => r.zoom >= zoom);
  const a = rows[i - 1], b = rows[i];
  const t = Math.log(zoom / a.zoom) / Math.log(b.zoom / a.zoom);
  const out = {} as Record<Zone, Material>;
  for (const z of Object.keys(a.zones) as Zone[]) {
    out[z] = { light: a.zones[z].light + (b.zones[z].light - a.zones[z].light) * t, dark: a.zones[z].dark + (b.zones[z].dark - a.zones[z].dark) * t };
  }
  return out;
}
