/**
 * How light each zone comes out on paper, as image tone (0 the darkest a board gets, 1 bare
 * paper), at its emptiest (`light`, fill 0) and fullest (`dark`, fill 1), by zoom. Measured by
 * the calibration lab (`npm run calibrate -- --write`) with the Classic pens on white paper,
 * Detail 1, a 0.35 mm pen and the default view; zoning matches the image against these.
 */
import type { Zone } from './board';

export type Material = { light: number; dark: number };

/** Zooms measured, and each zone's tone range at each. */
export const MATERIALS: { zoom: number; zones: Record<Zone, Material> }[] = [
  {
    zoom: 1,
    zones: {
      bare: { light: 0.998, dark: 0.998 },
      pour: { light: 0.771, dark: 0.036 },
      traces: { light: 0.888, dark: 0.784 },
      passives: { light: 0.901, dark: 0.353 },
      logic: { light: 0.922, dark: -0.078 },
      core: { light: 0.908, dark: -0.068 },
      power: { light: 0.272, dark: 0.236 },
    },
  },
  {
    zoom: 1.5,
    zones: {
      bare: { light: 0.997, dark: 0.997 },
      pour: { light: 0.783, dark: 0.084 },
      traces: { light: 0.923, dark: 0.852 },
      passives: { light: 0.907, dark: 0.431 },
      logic: { light: 0.913, dark: 0.013 },
      core: { light: 0.859, dark: 0.051 },
      power: { light: 0.414, dark: 0.359 },
    },
  },
  {
    zoom: 2,
    zones: {
      bare: { light: 0.995, dark: 0.995 },
      pour: { light: 0.788, dark: 0.137 },
      traces: { light: 0.932, dark: 0.848 },
      passives: { light: 0.923, dark: 0.478 },
      logic: { light: 0.936, dark: 0.088 },
      core: { light: 0.807, dark: 0.174 },
      power: { light: 0.486, dark: 0.412 },
    },
  },
  {
    zoom: 3,
    zones: {
      bare: { light: 0.991, dark: 0.991 },
      pour: { light: 0.793, dark: 0.172 },
      traces: { light: 0.948, dark: 0.845 },
      passives: { light: 0.923, dark: 0.604 },
      logic: { light: 0.934, dark: 0.278 },
      core: { light: 0.666, dark: 0.375 },
      power: { light: 0.54, dark: 0.439 },
    },
  },
  {
    zoom: 4.5,
    zones: {
      bare: { light: 0.984, dark: 0.984 },
      pour: { light: 0.799, dark: 0.193 },
      traces: { light: 0.937, dark: 0.729 },
      passives: { light: 0.934, dark: 0.688 },
      logic: { light: 0.843, dark: 0.35 },
      core: { light: 0.623, dark: 0.501 },
      power: { light: 0.602, dark: 0.477 },
    },
  },
  {
    zoom: 6,
    zones: {
      bare: { light: 0.982, dark: 0.982 },
      pour: { light: 0.781, dark: 0.224 },
      traces: { light: 0.921, dark: 0.775 },
      passives: { light: 0.944, dark: 0.702 },
      logic: { light: 0.754, dark: 0.411 },
      core: { light: 0.727, dark: 0.483 },
      power: { light: 0.597, dark: 0.575 },
    },
  },
  {
    zoom: 9,
    zones: {
      bare: { light: 0.979, dark: 0.979 },
      pour: { light: 0.809, dark: 0.269 },
      traces: { light: 1, dark: 0.842 },
      passives: { light: 0.919, dark: 0.735 },
      logic: { light: 0.713, dark: 0.538 },
      core: { light: 0.858, dark: 0.554 },
      power: { light: 0.727, dark: 0.479 },
    },
  },
];

/** Zone tone with the finishing copper hidden, measured by the calibration lab. */
export const STRUCTURE: typeof MATERIALS = [
  {
    zoom: 1,
    zones: {
      bare: { light: 0.998, dark: 0.998 },
      pour: { light: 0.955, dark: 0.669 },
      traces: { light: 0.884, dark: 0.788 },
      passives: { light: 0.907, dark: 0.409 },
      logic: { light: 0.933, dark: 0.278 },
      core: { light: 0.92, dark: 0.264 },
      power: { light: 0.3, dark: 0.337 },
    },
  },
  {
    zoom: 1.5,
    zones: {
      bare: { light: 0.997, dark: 0.997 },
      pour: { light: 0.967, dark: 0.717 },
      traces: { light: 0.915, dark: 0.852 },
      passives: { light: 0.91, dark: 0.452 },
      logic: { light: 0.927, dark: 0.332 },
      core: { light: 0.865, dark: 0.329 },
      power: { light: 0.431, dark: 0.436 },
    },
  },
  {
    zoom: 2,
    zones: {
      bare: { light: 0.995, dark: 0.995 },
      pour: { light: 0.971, dark: 0.777 },
      traces: { light: 0.931, dark: 0.854 },
      passives: { light: 0.923, dark: 0.512 },
      logic: { light: 0.949, dark: 0.38 },
      core: { light: 0.833, dark: 0.377 },
      power: { light: 0.5, dark: 0.513 },
    },
  },
  {
    zoom: 3,
    zones: {
      bare: { light: 0.991, dark: 0.991 },
      pour: { light: 0.977, dark: 0.815 },
      traces: { light: 0.939, dark: 0.844 },
      passives: { light: 0.928, dark: 0.622 },
      logic: { light: 0.93, dark: 0.498 },
      core: { light: 0.686, dark: 0.486 },
      power: { light: 0.55, dark: 0.541 },
    },
  },
  {
    zoom: 4.5,
    zones: {
      bare: { light: 0.984, dark: 0.984 },
      pour: { light: 0.981, dark: 0.834 },
      traces: { light: 0.916, dark: 0.733 },
      passives: { light: 0.94, dark: 0.695 },
      logic: { light: 0.908, dark: 0.581 },
      core: { light: 0.641, dark: 0.547 },
      power: { light: 0.605, dark: 0.616 },
    },
  },
  {
    zoom: 6,
    zones: {
      bare: { light: 0.982, dark: 0.982 },
      pour: { light: 0.956, dark: 0.833 },
      traces: { light: 0.914, dark: 0.781 },
      passives: { light: 0.947, dark: 0.695 },
      logic: { light: 0.748, dark: 0.556 },
      core: { light: 0.734, dark: 0.487 },
      power: { light: 0.598, dark: 0.604 },
    },
  },
  {
    zoom: 9,
    zones: {
      bare: { light: 0.979, dark: 0.979 },
      pour: { light: 0.99, dark: 0.861 },
      traces: { light: 0.946, dark: 0.842 },
      passives: { light: 0.924, dark: 0.73 },
      logic: { light: 0.85, dark: 0.712 },
      core: { light: 0.862, dark: 0.656 },
      power: { light: 0.726, dark: 0.528 },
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
