import { describe, expect, it } from 'vitest';
import { unzip, zip, ZipError } from '../../src/app/zip';
import { DesignError, packDesign, unpackDesign, type Design } from '../../src/app/design-file';
import { pictureId } from '../../src/app/image-store';
import { settingChanges } from '../../src/app/setting-changes';
import { drawingSize } from '../../src/app/snapshot-store';
import { validate } from '../../src/app/model';
import { DEFAULT_SETTINGS, type Settings } from '../../src/settings';
import type { Picture } from '../../src/picture';

const ART = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1 L9 9" stroke="#000"/></svg>';

async function picture(): Promise<Picture> {
  const w = 3, h = 2;
  // Half-transparent pixels too, which a round trip through a canvas would not keep exactly.
  const rgba = new Uint8ClampedArray(Array.from({ length: w * h * 4 }, (_, i) => (i * 37) % 256));
  return { id: await pictureId(rgba, w, h), name: 'tiny', w, h, rgba };
}

describe('zip', () => {
  it('reads back what it writes, text and bytes, deflated or stored', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255]);
    const long = 'copper '.repeat(2000);
    const files = await unzip(await zip([{ name: 'a.txt', text: long }, { name: 'b.bin', data: bytes }, { name: 'ü.txt', text: '' }]));
    expect(new TextDecoder().decode(files.get('a.txt'))).toBe(long);
    expect([...files.get('b.bin')!]).toEqual([...bytes]);
    expect(files.get('ü.txt')!.length).toBe(0);
  });

  it('refuses what is not a ZIP, damaged entries, and entries past the limit', async () => {
    await expect(unzip(new Blob(['not a zip at all, not even close']))).rejects.toThrow(ZipError);
    const good = new Uint8Array(await (await zip([{ name: 'a.txt', text: 'hello hello hello' }])).arrayBuffer());
    const bad = good.slice();
    bad[40] ^= 0xff;
    await expect(unzip(new Blob([bad]))).rejects.toThrow(ZipError);
    await expect(unzip(new Blob([good]), 4)).rejects.toThrow('too large');
  });
});

describe('design files', () => {
  it('carry settings, picture, artwork and drawing whole', async () => {
    const pic = await picture();
    const set: Settings = validate({ ...DEFAULT_SETTINGS, seed: 4242, routing: 4, image: pic.id, imageName: 'tiny', art: 'ffffffffffffffff', artName: 'logo', imageMasks: [] });
    const d: Design = { set, picture: pic, art: { id: 'ffffffffffffffff', name: 'logo', svg: ART }, svg: '<svg viewBox="0 0 297 210"></svg>', at: Date.UTC(2026, 11, 11, 14, 32), stats: { likeness: 0.71, ink: 12000, lifts: 900, seconds: 1800 } };
    const back = await unpackDesign(await packDesign(d));
    expect([...back.picture!.rgba]).toEqual([...pic.rgba]);
    expect(back.picture!.id).toBe(pic.id);
    expect(back.art!.svg).toBe(ART);
    // The artwork's id is worked out again from its source, and the settings name it.
    expect(back.set.art).toBe(back.art!.id);
    expect(back.set).toEqual({ ...set, art: back.art!.id });
    expect(back.svg).toBe(d.svg);
    expect(back.at).toBe(d.at);
    expect(back.stats).toEqual(d.stats);
  });

  it('read settings through validate(), and drop ids with nothing behind them', async () => {
    const file = await packDesign({ set: { ...DEFAULT_SETTINGS, image: 'abcdefabcdefabcd', imageName: 'gone', routing: 99, tilt: 'steep' as unknown as number }, picture: null, art: null, svg: null, at: 0, stats: null });
    const back = await unpackDesign(file);
    expect(back.set.image).toBe('');
    expect(back.set.routing).toBe(12);
    expect(back.set.tilt).toBe(DEFAULT_SETTINGS.tilt);
    expect(back.svg).toBeNull();
  });

  it('opens designs saved before the rename', async () => {
    const text = JSON.stringify({ format: 'isometricpcb-design', version: 1, settings: { seed: 123 } });
    const design = await unpackDesign(await zip([{ name: 'design.json', text }]));
    expect(design.set.seed).toBe(123);
  });

  it('refuses files that are not designs', async () => {
    await expect(unpackDesign(await zip([{ name: 'design.json', text: '{"format":"other"}' }]))).rejects.toThrow(DesignError);
    await expect(unpackDesign(new Blob(['nope']))).rejects.toThrow(DesignError);
  });
});

describe('setting changes', () => {
  it('lists what differs in the panel’s words, and nothing when the same', () => {
    const a = { ...DEFAULT_SETTINGS, routing: 1, seed: 7 };
    expect(settingChanges(a, { ...a })).toEqual([]);
    const b = { ...a, routing: 4, seed: 8, pour: !a.pour, imageMasks: [] };
    const changes = settingChanges(a, b);
    expect(changes.map((c) => c.label)).toEqual(['Routing amount', 'Ground pour', 'Seed']);
    expect(changes[0]).toMatchObject({ before: '100%', after: '400%' });
  });

  it('says a list was edited when its summary reads the same', () => {
    const rule = { type: 'resistor', weight: 2 } as unknown as Settings['partRules'][number];
    const a = { ...DEFAULT_SETTINGS, partRules: [rule] };
    const b = { ...DEFAULT_SETTINGS, partRules: [{ ...rule, weight: 3 }] };
    expect(settingChanges(a, b)).toEqual([{ key: 'partRules', label: 'Component rules', before: '1 rule', after: 'Edited' }]);
  });
});

describe('drawing size', () => {
  it('comes from the view box, or from the settings', () => {
    expect(drawingSize('<svg xmlns="x" width="297mm" height="210mm" viewBox="0 0 297 210">', DEFAULT_SETTINGS)).toEqual([297, 210]);
    expect(drawingSize('<svg>', { ...DEFAULT_SETTINGS, sheet: 'a3', landscape: true, panelCols: 1, panelRows: 1 })).toEqual([420, 297]);
  });
});
