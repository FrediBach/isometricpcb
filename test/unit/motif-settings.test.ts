import { afterEach, expect, test, vi } from 'vitest';
import { MOTIFS, MOTIF_MESSAGE_MAX, MOTIF_VARIATIONS } from '@/art-library';
import { packDesign, unpackDesign } from '@/app/design-file';
import { defaultsAt, loadSettings, persist, validate } from '@/app/model';
import { settingChanges } from '@/app/setting-changes';
import { DEFAULT_SETTINGS, REFERENCE_SETTINGS, type MotifSettings } from '@/settings';

const motif: MotifSettings = {
  mode: 'manual', id: MOTIFS[1].id, variation: 2, message: 'VCC & GND / RÉV. B',
  x: 0.7645, y: 0.42, size: 0.34, turn: -90, layer: 'copper', line: 1.5,
};
const set = { ...DEFAULT_SETTINGS, motif };

afterEach(() => { vi.unstubAllGlobals(); });

test('art is opt-in on a new drawing, a reset and a drawing from before the library', () => {
  expect(DEFAULT_SETTINGS.motif.mode).toBe('off');
  expect(REFERENCE_SETTINGS.motif.mode).toBe('off');
  expect(defaultsAt(set).motif.mode).toBe('off');
  for (const bad of [undefined, null, 42, [], { mode: 'yes' }]) {
    expect(validate({ ...set, motif: bad as MotifSettings }).motif).toEqual(DEFAULT_SETTINGS.motif);
  }
});

test('a link keeps a known motif, clamps its controls and rejects unplottable captions', () => {
  const bad = { ...motif, id: 'missing', variation: 20, message: '⚡', x: -1, y: 4, size: 2, turn: 240, layer: 'paint', line: 0 };
  expect(validate({ ...set, motif: bad as MotifSettings }).motif).toEqual({
    mode: 'manual', id: DEFAULT_SETTINGS.motif.id, variation: MOTIF_VARIATIONS - 1, message: '',
    x: 0, y: 1, size: 1.5, turn: 180, layer: 'silk', line: 0.25,
  });
  expect(validate({ ...set, motif: { ...motif, message: 'A'.repeat(100) } }).motif.message).toHaveLength(MOTIF_MESSAGE_MAX);
});

test('a saved motif travels in the link, independently of the local SVG', () => {
  let saved = '';
  const location = { hash: '' };
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { replaceState: (_state: unknown, _title: string, hash: string) => { location.hash = hash; } });
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } });
  const art = '0123456789abcdef';
  persist({ ...set, art });
  const link = location.hash;
  expect(link).not.toContain(art);
  location.hash = '';
  expect(loadSettings()).toMatchObject({ motif, art });
  location.hash = '#7/';
  expect(loadSettings().motif.mode).toBe('off');
  location.hash = '#7/motif=' + encodeURIComponent('{"mode":"auto"}');
  expect(loadSettings().motif).toEqual({ ...DEFAULT_SETTINGS.motif, mode: 'auto' });
  saved = '';
  location.hash = link;
  expect(loadSettings()).toMatchObject({ motif, art: '' });
  for (const mode of ['off', 'auto'] as const) {
    persist({ ...set, motif: { ...motif, mode } });
    expect(location.hash).not.toContain('VCC');
    expect(loadSettings().motif.mode).toBe(mode);
  }
});

test('design files carry the generator settings without an artwork file', async () => {
  const file = await packDesign({ set, picture: null, art: null, svg: null, at: 0, stats: null });
  const back = await unpackDesign(file);
  expect(back.set.motif).toEqual(motif);
  expect(back.art).toBeNull();
});

test('snapshot comparisons name the chosen design and show edits in the same units as the controls', () => {
  const { mode, ...manual } = motif;
  expect(settingChanges(set, { ...set, motif: { ...manual, mode } })).toEqual([]);
  expect(settingChanges(DEFAULT_SETTINGS, set)).toEqual([
    { key: 'motif', label: 'Generative art', before: 'Off', after: `${MOTIFS[1].name} · 3` },
  ]);
  expect(settingChanges(set, { ...set, motif: { ...motif, size: 0.55 } })[0]).toMatchObject({ before: '34%', after: '55%' });
});
