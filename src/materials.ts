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
      pour: { light: 0.773, dark: 0.057 },
      traces: { light: 0.884, dark: 0.788 },
      passives: { light: 0.907, dark: 0.409 },
      logic: { light: 0.914, dark: -0.1 },
      core: { light: 0.888, dark: -0.086 },
      power: { light: 0.277, dark: 0.27 },
    },
  },
  {
    zoom: 1.5,
    zones: {
      bare: { light: 0.997, dark: 0.997 },
      pour: { light: 0.787, dark: 0.099 },
      traces: { light: 0.915, dark: 0.852 },
      passives: { light: 0.91, dark: 0.452 },
      logic: { light: 0.929, dark: -0.015 },
      core: { light: 0.899, dark: 0.035 },
      power: { light: 0.451, dark: 0.37 },
    },
  },
  {
    zoom: 2,
    zones: {
      bare: { light: 0.995, dark: 0.995 },
      pour: { light: 0.795, dark: 0.112 },
      traces: { light: 0.931, dark: 0.854 },
      passives: { light: 0.923, dark: 0.512 },
      logic: { light: 0.959, dark: 0.056 },
      core: { light: 0.85, dark: 0.147 },
      power: { light: 0.518, dark: 0.444 },
    },
  },
  {
    zoom: 3,
    zones: {
      bare: { light: 0.991, dark: 0.991 },
      pour: { light: 0.798, dark: 0.115 },
      traces: { light: 0.939, dark: 0.844 },
      passives: { light: 0.928, dark: 0.622 },
      logic: { light: 0.965, dark: 0.167 },
      core: { light: 0.67, dark: 0.339 },
      power: { light: 0.568, dark: 0.468 },
    },
  },
  {
    zoom: 4.5,
    zones: {
      bare: { light: 0.984, dark: 0.984 },
      pour: { light: 0.803, dark: 0.12 },
      traces: { light: 0.916, dark: 0.733 },
      passives: { light: 0.94, dark: 0.695 },
      logic: { light: 0.895, dark: 0.247 },
      core: { light: 0.716, dark: 0.491 },
      power: { light: 0.617, dark: 0.617 },
    },
  },
  {
    zoom: 6,
    zones: {
      bare: { light: 0.982, dark: 0.982 },
      pour: { light: 0.806, dark: 0.117 },
      traces: { light: 0.914, dark: 0.781 },
      passives: { light: 0.947, dark: 0.695 },
      logic: { light: 0.768, dark: 0.403 },
      core: { light: 0.586, dark: 0.484 },
      power: { light: 0.599, dark: 0.585 },
    },
  },
  {
    zoom: 9,
    zones: {
      bare: { light: 0.979, dark: 0.979 },
      pour: { light: 0.81, dark: 0.128 },
      traces: { light: 0.946, dark: 0.842 },
      passives: { light: 0.924, dark: 0.73 },
      logic: { light: 0.805, dark: 0.514 },
      core: { light: 0.868, dark: 0.527 },
      power: { light: 0.726, dark: 0.531 },
    },
  },
];

/** Zone tone with the finishing copper hidden, measured by the calibration lab. */
export const STRUCTURE: typeof MATERIALS = [
  {
    zoom: 1,
    zones: {
      bare: { light: 0.998, dark: 0.998 },
      pour: { light: 0.957, dark: 0.787 },
      traces: { light: 0.884, dark: 0.788 },
      passives: { light: 0.907, dark: 0.409 },
      logic: { light: 0.914, dark: 0.26 },
      core: { light: 0.888, dark: 0.242 },
      power: { light: 0.277, dark: 0.349 },
    },
  },
  {
    zoom: 1.5,
    zones: {
      bare: { light: 0.997, dark: 0.997 },
      pour: { light: 0.969, dark: 0.808 },
      traces: { light: 0.915, dark: 0.852 },
      passives: { light: 0.91, dark: 0.452 },
      logic: { light: 0.929, dark: 0.349 },
      core: { light: 0.899, dark: 0.347 },
      power: { light: 0.451, dark: 0.445 },
    },
  },
  {
    zoom: 2,
    zones: {
      bare: { light: 0.995, dark: 0.995 },
      pour: { light: 0.975, dark: 0.843 },
      traces: { light: 0.931, dark: 0.854 },
      passives: { light: 0.923, dark: 0.512 },
      logic: { light: 0.959, dark: 0.349 },
      core: { light: 0.85, dark: 0.374 },
      power: { light: 0.518, dark: 0.503 },
    },
  },
  {
    zoom: 3,
    zones: {
      bare: { light: 0.991, dark: 0.991 },
      pour: { light: 0.98, dark: 0.886 },
      traces: { light: 0.939, dark: 0.844 },
      passives: { light: 0.928, dark: 0.622 },
      logic: { light: 0.965, dark: 0.448 },
      core: { light: 0.67, dark: 0.493 },
      power: { light: 0.568, dark: 0.558 },
    },
  },
  {
    zoom: 4.5,
    zones: {
      bare: { light: 0.984, dark: 0.984 },
      pour: { light: 0.981, dark: 0.936 },
      traces: { light: 0.916, dark: 0.733 },
      passives: { light: 0.94, dark: 0.695 },
      logic: { light: 0.895, dark: 0.568 },
      core: { light: 0.716, dark: 0.547 },
      power: { light: 0.617, dark: 0.641 },
    },
  },
  {
    zoom: 6,
    zones: {
      bare: { light: 0.982, dark: 0.982 },
      pour: { light: 0.99, dark: 0.971 },
      traces: { light: 0.914, dark: 0.781 },
      passives: { light: 0.947, dark: 0.695 },
      logic: { light: 0.768, dark: 0.581 },
      core: { light: 0.586, dark: 0.487 },
      power: { light: 0.599, dark: 0.616 },
    },
  },
  {
    zoom: 9,
    zones: {
      bare: { light: 0.979, dark: 0.979 },
      pour: { light: 0.99, dark: 0.874 },
      traces: { light: 0.946, dark: 0.842 },
      passives: { light: 0.924, dark: 0.73 },
      logic: { light: 0.805, dark: 0.712 },
      core: { light: 0.868, dark: 0.656 },
      power: { light: 0.726, dark: 0.553 },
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
