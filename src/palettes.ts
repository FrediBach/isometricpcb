import type { Settings } from './settings';

export type Palette = {
  name: string;
  /** In pen order: shadows, copper, silkscreen, package tops, linework. */
  pens: Settings['pens'];
};

/**
 * The pens the layout reads the picture with, and the calibration lab measures with, on
 * white paper: a copper pen for the traces, a solder-mask green for the silkscreen and a
 * plum for the dark package tops. Fixed, so the palettes can change without moving a part.
 */
export const REFERENCE_PENS: Settings['pens'] = ['#3f537d', '#c2652a', '#1f8a5a', '#8c2f5a', '#1b1e23'];

/**
 * Pen sets for the five layers, all built like Newsprint: two colours that harmonise carry
 * the copper and the package tops, and the other three pens are quiet, dark greys, each
 * barely tinted toward one hue so it belongs to the set. The shadows grey sits near
 * L 0.32 in OKLCH, the silkscreen grey near 0.47 and the linework near 0.15, so it is
 * always the darkest. Any two pens in a set are at least 0.14 apart in OKLab.
 */
export const PALETTES: Palette[] = [
  { name: 'Newsprint', pens: ['#333333', '#439081', '#5d5d5d', '#d40f0c', '#0b0b0b'] },
  { name: 'Harbour', pens: ['#2e3339', '#2e7ac7', '#565b61', '#e96e50', '#0a0e11'] },
  { name: 'Saffron', pens: ['#37322e', '#d09a21', '#5f5a55', '#b61537', '#0e0a08'] },
  { name: 'Moss', pens: ['#32342e', '#7b9941', '#5b5d57', '#a23e7c', '#0b0c08'] },
  { name: 'Lagoon', pens: ['#2c3437', '#10a6ad', '#545d5f', '#ca2f7d', '#090e10'] },
  { name: 'Ember', pens: ['#38312f', '#e07227', '#605957', '#7048b1', '#0e0a09'] },
  { name: 'Pine', pens: ['#2c322f', '#3f8c63', '#535a56', '#e7ac2a', '#080c0a'] },
  { name: 'Brick', pens: ['#373130', '#bc4b37', '#5f5958', '#5aacd5', '#0e0a0a'] },
];

/** The palette the pens match exactly, if any. */
export function currentPalette(pens: readonly string[]): Palette | undefined {
  return PALETTES.find((p) => p.pens.every((c, i) => c.toLowerCase() === pens[i]?.toLowerCase()));
}
