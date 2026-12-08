/**
 * Board art on the main thread: an SVG file read as text, checked by reading it as the worker
 * will, and kept in Cache Storage by a hash of its source, as pictures are. The worker is sent
 * the source and reads it again itself. Without Cache Storage, artwork lasts as long as the tab.
 */
import { readSvg, UnreadableArt } from '../art';
import { ARTWORK, LOCAL, read, write } from '../netcache';
import { contentId, nameOf } from './image-store';

/** An artwork as kept: its content id, its name from the file name, and its SVG source. */
export type StoredArt = { id: string; name: string; svg: string };

/** The largest SVG file taken, bytes. */
const MAX_BYTES = 4 << 20;
/** Artworks this tab has seen, for when Cache Storage isn't there. */
const memory = new Map<string, StoredArt>();

const keyOf = (id: string) => `${LOCAL}art/${id}`;

/** Read an SVG file and work out its id; throws `UnreadableArt` with a plain message if it can't be used. */
export async function readArt(file: File): Promise<StoredArt> {
  if (file.size > MAX_BYTES) throw new UnreadableArt('That SVG is larger than 4 MB. Simplify it and try again.');
  const svg = await file.text();
  readSvg(svg);
  return { id: await contentId(new TextEncoder().encode(svg)), name: nameOf(file.name), svg };
}

/** Keep an artwork for later visits. */
export async function saveArt(a: StoredArt): Promise<void> {
  memory.set(a.id, a);
  await write(ARTWORK, keyOf(a.id), JSON.stringify({ name: a.name, svg: a.svg }), 'application/json');
}

/** A stored artwork by id, or null if this browser doesn't have it. */
export async function loadArt(id: string): Promise<StoredArt | null> {
  const known = memory.get(id);
  if (known) return known;
  const hit = await read(ARTWORK, keyOf(id), (r) => r.json() as Promise<{ name?: unknown; svg?: unknown }>, Infinity);
  const v = hit?.value;
  if (!v || typeof v.svg !== 'string') return null;
  const a = { id, name: typeof v.name === 'string' ? v.name : '', svg: v.svg };
  memory.set(id, a);
  return a;
}
