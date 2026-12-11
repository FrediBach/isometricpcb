/**
 * A persistent store for the pictures boards are drawn from, kept in the browser's Cache Storage
 * so it survives reloads and is shared by every tab and the worker. If Cache Storage isn't there
 * (private windows, insecure origins) nothing is kept.
 */

const STORED_AT = 'x-stored-at';
/** Synthetic origin for keys that aren't real URLs. */
export const LOCAL = 'https://cache.isometricpcb.local/';

type Store = { name: string; maxEntries: number };

const opened = new Map<string, Promise<Cache | null>>();
const writes = new Map<string, number>();
/** Prune a store after this many writes, and once when it's first opened. */
const PRUNE_EVERY = 25;

function open(store: Store): Promise<Cache | null> {
  let c = opened.get(store.name);
  if (!c) {
    c = (async () => {
      try {
        if (typeof caches === 'undefined') return null;
        const cache = await caches.open(store.name);
        void prune(cache, store.maxEntries);
        return cache;
      } catch {
        return null;
      }
    })();
    opened.set(store.name, c);
  }
  return c;
}

/** Drop the oldest entries beyond the cap. Cache Storage lists keys in insertion order, and a re-put moves a key to the end. */
async function prune(cache: Cache, max: number): Promise<void> {
  try {
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
  } catch {
    /* best effort */
  }
}

export type Hit<T> = { value: T; fresh: boolean };

/** Read a cached value. `fresh` says whether it's younger than `ttlMs`. */
export async function read<T>(store: Store, key: string, as: (r: Response) => Promise<T>, ttlMs: number): Promise<Hit<T> | null> {
  const cache = await open(store);
  if (!cache) return null;
  try {
    const r = await cache.match(key);
    if (!r) return null;
    const at = Number(r.headers.get(STORED_AT) ?? 0);
    return { value: await as(r), fresh: Date.now() - at < ttlMs };
  } catch {
    return null;
  }
}

/** Store a body (or null for "nothing here") under a key. */
export async function write(store: Store, key: string, body: BodyInit | null, type = 'application/octet-stream'): Promise<void> {
  const cache = await open(store);
  if (!cache) return;
  try {
    await cache.put(key, new Response(body, { headers: { [STORED_AT]: String(Date.now()), 'content-type': type, 'x-empty': body === null ? '1' : '0' } }));
    const n = (writes.get(store.name) ?? 0) + 1;
    writes.set(store.name, n);
    if (n % PRUNE_EVERY === 0) void prune(cache, store.maxEntries);
  } catch {
    /* quota exceeded or similar: just don't cache */
  }
}

/** Drop a key. */
export async function remove(store: Store, key: string): Promise<void> {
  const cache = await open(store);
  try {
    await cache?.delete(key);
  } catch {
    /* best effort */
  }
}

/** Whether the store keeps anything: false without Cache Storage. */
export const storable = (store: Store): Promise<boolean> => open(store).then((c) => !!c);

/** Body bytes, or null for an entry stored as empty. */
export const bytes = async (r: Response): Promise<ArrayBuffer | null> => (r.headers.get('x-empty') === '1' ? null : r.arrayBuffer());

/** Images the user drew from, normalised (see `src/app/image-store.ts`): up to about 4 MB each. */
export const IMAGES: Store = { name: 'isometricpcb-images-v1', maxEntries: 8 };

/** SVG artwork laid on boards (see `src/app/art-store.ts`): its name and source. */
export const ARTWORK: Store = { name: 'isometricpcb-art-v1', maxEntries: 16 };

/**
 * Drawings kept to compare with (see `src/app/snapshot-store.ts`): an index, each drawing's SVG and
 * the pictures and artwork they were drawn from. Never pruned by count: entries go when their
 * snapshot is removed, and the filmstrip holds a bounded number.
 */
export const SNAPSHOTS: Store = { name: 'isometricpcb-snapshots-v1', maxEntries: 100_000 };
