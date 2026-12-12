/**
 * A design as one file: its settings, the picture and the board art it is drawn from, and the
 * drawing itself, packed in a ZIP, so a design can move to another browser whole. Reading one
 * back checks every part as choosing it would: the settings through `validate()`, the picture's
 * size and id from its pixels, the artwork by reading it.
 */
import { readSvg, UnreadableArt } from '../art';
import type { Picture } from '../picture';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import type { StoredArt } from './art-store';
import { contentId, decodePicture, encodePicture, MAX_SIDE, pictureId } from './image-store';
import { validate } from './model';
import { unzip, zip, ZipError } from './zip';

const FORMAT = 'floating-input-design';
const LEGACY_FORMAT = 'isometricpcb-design';
const VERSION = 1;
/** The largest board art taken, bytes, as when choosing it. */
const MAX_ART = 4 << 20;

/** What a design's drawing measured when it was kept. */
export type DesignStats = { likeness: number | null; ink: number; lifts: number; seconds: number };

/** A design: settings whose `image` and `art` name the picture and artwork that come with it. */
export type Design = {
  set: Settings;
  picture: Picture | null;
  art: StoredArt | null;
  /** The drawing as it was made, with its pens. */
  svg: string | null;
  /** When it was kept, ms since 1970. */
  at: number;
  stats: DesignStats | null;
};

/** A design file that can't be used, with a message that says why in plain words. */
export class DesignError extends Error {}

const NAMES = { design: 'design.json', picture: 'picture.bin', art: 'artwork.svg', svg: 'drawing.svg' };

/** The design as a ZIP. */
export function packDesign(d: Design): Promise<Blob> {
  const info = { format: FORMAT, version: VERSION, kept: new Date(d.at).toISOString(), settings: d.set, stats: d.stats };
  return zip([
    { name: NAMES.design, text: JSON.stringify(info, null, 1) },
    ...(d.picture ? [{ name: NAMES.picture, data: new Uint8Array(encodePicture(d.picture)) }] : []),
    ...(d.art ? [{ name: NAMES.art, text: d.art.svg }] : []),
    ...(d.svg ? [{ name: NAMES.svg, text: d.svg }] : []),
  ], new Date(d.at));
}

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** Read a design file back; throws `DesignError` if it isn't one or a part of it can't be used. */
export async function unpackDesign(file: Blob): Promise<Design> {
  let files: Map<string, Uint8Array>;
  try {
    files = await unzip(file);
  } catch (e) {
    throw new DesignError(e instanceof ZipError ? e.message : 'That file couldn’t be read.');
  }
  const utf8 = new TextDecoder();
  const text = (name: string) => {
    const b = files.get(name);
    return b ? utf8.decode(b) : null;
  };
  let info: { format?: unknown; settings?: unknown; kept?: unknown; stats?: unknown };
  try {
    info = JSON.parse(text(NAMES.design) ?? 'null') ?? {};
  } catch {
    info = {};
  }
  if ((info.format !== FORMAT && info.format !== LEGACY_FORMAT) || !info.settings || typeof info.settings !== 'object') throw new DesignError('That isn’t a design saved from Floating Input.');

  let picture: Picture | null = null;
  const pb = files.get(NAMES.picture);
  if (pb) {
    const p = decodePicture('', pb.slice().buffer);
    if (!p || p.w > MAX_SIDE || p.h > MAX_SIDE || !p.w || !p.h) throw new DesignError('The picture in that design is damaged.');
    picture = { ...p, id: await pictureId(p.rgba, p.w, p.h) };
  }

  let art: StoredArt | null = null;
  const svg = text(NAMES.art);
  if (svg !== null) {
    if (svg.length > MAX_ART) throw new DesignError('The board art in that design is larger than 4 MB.');
    try {
      readSvg(svg);
    } catch (e) {
      throw new DesignError(e instanceof UnreadableArt ? `The board art in that design can’t be used. ${e.message}` : 'The board art in that design can’t be used.');
    }
    art = { id: await contentId(new TextEncoder().encode(svg)), name: '', svg };
  }

  const raw = { ...DEFAULT_SETTINGS, ...(info.settings as Partial<Settings>) };
  const set = validate({ ...raw, image: picture?.id ?? '', imageName: picture ? raw.imageName : '', art: art?.id ?? '', artName: art ? raw.artName : '' });
  if (art) art = { ...art, name: set.artName };
  const s = info.stats && typeof info.stats === 'object' ? (info.stats as Record<string, unknown>) : null;
  const stats = s && { likeness: typeof s.likeness === 'number' && Number.isFinite(s.likeness) ? s.likeness : null, ink: finite(s.ink), lifts: finite(s.lifts), seconds: finite(s.seconds) };
  const at = typeof info.kept === 'string' ? Date.parse(info.kept) : NaN;
  const drawing = text(NAMES.svg);
  return { set, picture, art, svg: drawing && /^\s*(<\?xml[^>]*>\s*)?<svg\b/.test(drawing) ? drawing : null, at: Number.isFinite(at) ? at : Date.now(), stats };
}
