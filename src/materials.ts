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
      pour: { light: 0.656, dark: 0.15 },
      traces: { light: 0.896, dark: 0.786 },
      passives: { light: 0.898, dark: 0.359 },
      logic: { light: 0.925, dark: 0.091 },
      core: { light: 0.902, dark: 0.108 },
      power: { light: 0.275, dark: 0.176 },
    },
  },
  {
    zoom: 1.5,
    zones: {
      bare: { light: 0.994, dark: 0.994 },
      pour: { light: 0.722, dark: 0.108 },
      traces: { light: 0.923, dark: 0.853 },
      passives: { light: 0.903, dark: 0.435 },
      logic: { light: 0.937, dark: 0.037 },
      core: { light: 0.866, dark: 0.063 },
      power: { light: 0.421, dark: 0.285 },
    },
  },
  {
    zoom: 2,
    zones: {
      bare: { light: 0.991, dark: 0.991 },
      pour: { light: 0.743, dark: 0.154 },
      traces: { light: 0.931, dark: 0.849 },
      passives: { light: 0.925, dark: 0.502 },
      logic: { light: 0.937, dark: 0.094 },
      core: { light: 0.803, dark: 0.184 },
      power: { light: 0.468, dark: 0.373 },
    },
  },
  {
    zoom: 3,
    zones: {
      bare: { light: 0.986, dark: 0.986 },
      pour: { light: 0.766, dark: 0.213 },
      traces: { light: 0.941, dark: 0.843 },
      passives: { light: 0.922, dark: 0.623 },
      logic: { light: 0.948, dark: 0.261 },
      core: { light: 0.749, dark: 0.382 },
      power: { light: 0.551, dark: 0.43 },
    },
  },
  {
    zoom: 4.5,
    zones: {
      bare: { light: 0.975, dark: 0.975 },
      pour: { light: 0.777, dark: 0.249 },
      traces: { light: 0.937, dark: 0.729 },
      passives: { light: 0.939, dark: 0.715 },
      logic: { light: 0.847, dark: 0.393 },
      core: { light: 0.644, dark: 0.526 },
      power: { light: 0.617, dark: 0.521 },
    },
  },
  {
    zoom: 6,
    zones: {
      bare: { light: 0.968, dark: 0.968 },
      pour: { light: 0.796, dark: 0.312 },
      traces: { light: 0.921, dark: 0.773 },
      passives: { light: 0.936, dark: 0.692 },
      logic: { light: 0.852, dark: 0.522 },
      core: { light: 0.721, dark: 0.518 },
      power: { light: 0.696, dark: 0.532 },
    },
  },
  {
    zoom: 9,
    zones: {
      bare: { light: 0.962, dark: 0.962 },
      pour: { light: 0.801, dark: 0.254 },
      traces: { light: 1, dark: 0.842 },
      passives: { light: 0.955, dark: 0.73 },
      logic: { light: 0.838, dark: 0.515 },
      core: { light: 0.776, dark: 0.605 },
      power: { light: 0.75, dark: 0.552 },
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
