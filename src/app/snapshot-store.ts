/**
 * Snapshots: drawings kept to compare with, in Cache Storage so they outlast the tab. Each keeps
 * its settings, a thumbnail and what it measured in an index, its SVG gzipped, and its own copy
 * of the picture and artwork it was drawn from, shared by snapshots of the same picture, since
 * the picture store forgets old pictures. Without Cache Storage they last as long as the tab.
 */
import { layout } from '../panels';
import type { Picture } from '../picture';
import type { Settings } from '../settings';
import { bytes, LOCAL, read, remove, SNAPSHOTS, storable, write } from '../netcache';
import type { StoredArt } from './art-store';
import type { DesignStats } from './design-file';
import { decodePicture, encodePicture } from './image-store';
import { validate } from './model';

/** The most snapshots the filmstrip holds. */
export const SNAPSHOTS_MAX = 24;

/** A kept drawing, as listed: its drawing, picture and artwork are fetched when needed. */
export type Snapshot = {
  id: string;
  /** When it was kept, ms since 1970. */
  at: number;
  /** The settings it was drawn with; `image` and `art` name its own copies. */
  set: Settings;
  stats: DesignStats;
  /** Size of its SVG, mm: the sheet, or the wall of a set. */
  sheet: [number, number];
  /** A small picture of the drawing, as a data URL. */
  thumb: string;
};

const key = (path: string) => `${LOCAL}${path}`;
const INDEX = key('index');
const svgKey = (id: string) => key(`svg/${id}`);
const pictureKey = (id: string) => key(`picture/${id}`);
const artKey = (id: string) => key(`art/${id}`);

/** Everything, when Cache Storage isn't there. */
const memory = new Map<string, Uint8Array | string>();
let persistent: Promise<boolean> | null = null;
const lasting = () => (persistent ??= storable(SNAPSHOTS));

async function put(k: string, body: Uint8Array | string): Promise<void> {
  if (await lasting()) await write(SNAPSHOTS, k, typeof body === 'string' ? body : (body as BlobPart), typeof body === 'string' ? 'application/json' : undefined);
  else memory.set(k, body);
}

async function get(k: string): Promise<Uint8Array | null> {
  if (!(await lasting())) {
    const v = memory.get(k);
    return v === undefined ? null : typeof v === 'string' ? new TextEncoder().encode(v) : v;
  }
  const hit = await read(SNAPSHOTS, k, bytes, Infinity);
  return hit?.value ? new Uint8Array(hit.value) : null;
}

async function drop(k: string): Promise<void> {
  memory.delete(k);
  await remove(SNAPSHOTS, k);
}

async function through(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());
}

/** Gzipped where the browser can; `unpack()` tells by gzip's first two bytes. */
async function pack(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return data;
  try {
    return await through(data, new CompressionStream('gzip'));
  } catch {
    return data;
  }
}

const unpack = (data: Uint8Array) => (data[0] === 0x1f && data[1] === 0x8b ? through(data, new DecompressionStream('gzip')) : Promise.resolve(data));

// Writes to the index and deletions run one after another, so a removal can't overtake a keep.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job);
  queue = next.catch(() => {});
  return next;
}

/** The kept snapshots, oldest first. */
export async function listSnapshots(): Promise<Snapshot[]> {
  const raw = await get(INDEX);
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(new TextDecoder().decode(raw));
    if (!Array.isArray(list)) return [];
    return list.filter((s): s is Snapshot => !!s && typeof s.id === 'string' && typeof s.thumb === 'string' && !!s.set && !!s.stats)
      .map((s) => ({ ...s, set: validate(s.set) }));
  } catch {
    return [];
  }
}

const saveIndex = (list: Snapshot[]) => put(INDEX, JSON.stringify(list));

/** Keep a snapshot with its drawing and its own copies of its picture and artwork; `list` is the index after it. */
export function saveSnapshot(s: Snapshot, files: { svg: string; picture: Picture | null; art: StoredArt | null }, list: Snapshot[]): Promise<void> {
  return serial(async () => {
    await put(svgKey(s.id), await pack(new TextEncoder().encode(files.svg)));
    if (files.picture && !(await get(pictureKey(files.picture.id)))) await put(pictureKey(files.picture.id), await pack(new Uint8Array(encodePicture(files.picture))));
    if (files.art && !(await get(artKey(files.art.id)))) await put(artKey(files.art.id), await pack(new TextEncoder().encode(files.art.svg)));
    await saveIndex(list);
  });
}

/** Forget a snapshot, and the picture and artwork no snapshot in `list`, the index after it, still needs. */
export function removeSnapshot(gone: Snapshot, list: Snapshot[]): Promise<void> {
  return serial(async () => {
    await saveIndex(list);
    await drop(svgKey(gone.id));
    if (gone.set.image && !list.some((s) => s.set.image === gone.set.image)) await drop(pictureKey(gone.set.image));
    if (gone.set.art && !list.some((s) => s.set.art === gone.set.art)) await drop(artKey(gone.set.art));
  });
}

/** A snapshot's drawing. */
export async function snapshotSvg(id: string): Promise<string | null> {
  const b = await get(svgKey(id));
  return b ? new TextDecoder().decode(await unpack(b)) : null;
}

/** A snapshot's picture and artwork, as it keeps them. */
export async function snapshotFiles(s: Snapshot): Promise<{ picture: Picture | null; art: StoredArt | null }> {
  const [pb, ab] = await Promise.all([s.set.image ? get(pictureKey(s.set.image)) : null, s.set.art ? get(artKey(s.set.art)) : null]);
  const p = pb && decodePicture(s.set.image, (await unpack(pb)).slice().buffer);
  const art = ab && { id: s.set.art, name: s.set.artName, svg: new TextDecoder().decode(await unpack(ab)) };
  return { picture: p ?? null, art: art ?? null };
}

/** A new snapshot's id: when it was kept, and a count against two in the same millisecond. */
let made = 0;
export const snapshotId = (at: number) => `${at.toString(36)}-${(made++).toString(36)}`;

/** The size of a drawing, mm, from its SVG's view box; failing that, from its settings. */
export function drawingSize(svg: string, set: Settings): [number, number] {
  const m = /<svg\b[^>]*\bviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(svg);
  const w = m ? Number(m[1]) : NaN, h = m ? Number(m[2]) : NaN;
  return w > 0 && h > 0 ? [w, h] : layout(set).wall;
}

/** The longest side of a thumbnail, px: twice what the filmstrip shows. */
const THUMB = 240;

/**
 * A drawing as a small picture, drawn by the browser from an image of its SVG, so nothing in the
 * SVG runs. On the paper's colour where the SVG gives none.
 */
export async function thumbnail(svg: string, sheet: [number, number]): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = THUMB / Math.max(sheet[0], sheet[1]);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sheet[0] * k));
    canvas.height = Math.max(1, Math.round(sheet[1] * k));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--fb-paper').trim() || '#f2f1eb';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL('image/webp', 0.82);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
