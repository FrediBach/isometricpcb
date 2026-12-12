import { useEffect, useRef, useState } from 'react';
import type { Picture } from '../picture';
import { boardName, type Settings } from '../settings';
import type { StoredArt } from './art-store';
import { packDesign, unpackDesign, DesignError, type Design, type DesignStats } from './design-file';
import { slug } from './model';
import { scoreLook, type RenderResult } from './renderer';
import {
  drawingSize, listSnapshots, removeSnapshot, saveSnapshot, snapshotFiles, snapshotId, snapshotSvg, SNAPSHOTS_MAX, thumbnail, type Snapshot,
} from './snapshot-store';

/** How a snapshot is laid against the drawing on show: a divider across the sheet, or the two in turn. */
export type CompareMode = 'wipe' | 'blink';

/** The selected snapshot's drawing, as an object URL of its SVG, for an image over the paper. */
export type Shown = { id: string; url: string; sheet: [number, number] };

export type SnapshotsState = {
  list: Snapshot[];
  selected: Snapshot | null;
  /** The selected snapshot's drawing, once it has loaded, to lay over the paper. */
  compare: { shown: Shown; mode: CompareMode; at: number } | null;
  mode: CompareMode;
  setMode: (m: CompareMode) => void;
  /** Choose a snapshot to compare with, or none. */
  select: (id: string | null) => void;
  /** Something is being kept, read or written. */
  busy: boolean;
  /** Why the last keep, import or export failed. */
  error: string;
  full: boolean;
  /**
   * Keep the drawing on show with the settings it was drawn with, the pens and paper it shows in
   * (`now`), and the picture and artwork it was drawn from, when they are the ones on hand.
   */
  keep: (result: RenderResult, now: Settings, picture: Picture | null, art: StoredArt | null) => Promise<void>;
  remove: (id: string) => void;
  /** A snapshot's settings with its own picture and artwork, to bring it back. */
  take: (id: string) => Promise<Design | null>;
  /** Download a snapshot as a design file. */
  exportOne: (id: string) => Promise<void>;
  /** Read a design file, keep it in the filmstrip if there is room, and give it back to adopt. */
  importFile: (file: File) => Promise<Design | null>;
};

/** What a drawing measures: its likeness through the pens and paper of `set`, if it was scored through them, ink, lifts and time. */
export function drawingStats(r: RenderResult, set: Settings): DesignStats {
  return { likeness: r.likeness?.look === scoreLook(set) ? r.likeness.score : null, ink: r.stats.ink, lifts: r.stats.lifts, seconds: r.stats.seconds };
}

/** The snapshots this browser keeps, the one chosen to compare with, and keeping, removing, exporting and importing them. */
export function useSnapshots(): SnapshotsState {
  const [list, setList] = useState<Snapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [mode, setMode] = useState<CompareMode>('wipe');
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState('');
  // The list as the last change left it, so two quick changes build on each other.
  const current = useRef<Snapshot[]>([]);
  // The stored list loading: a keep waits for it, so it can't write an index without the snapshots already kept.
  const loading = useRef<Promise<void> | null>(null);

  useEffect(() => {
    let live = true;
    loading.current = listSnapshots().then((l) => {
      if (!live) return;
      current.current = l;
      setList(l);
    });
    return () => {
      live = false;
    };
  }, []);

  const selected = list.find((s) => s.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected) return;
    let live = true;
    let url = '';
    void snapshotSvg(selected.id).then((svg) => {
      if (!live || !svg) return;
      url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      setShown({ id: selected.id, url, sheet: selected.sheet });
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [selected]);

  function update(next: Snapshot[]): void {
    current.current = next;
    setList(next);
  }

  async function task<T>(job: () => Promise<T>, failure: string): Promise<T | null> {
    setBusy((n) => n + 1);
    setError('');
    try {
      return await job();
    } catch (e) {
      setError(e instanceof DesignError ? e.message : failure);
      return null;
    } finally {
      setBusy((n) => n - 1);
    }
  }

  async function add(d: { set: Settings; svg: string; picture: Picture | null; art: StoredArt | null; stats: DesignStats; at?: number }): Promise<Snapshot> {
    const at = d.at ?? Date.now();
    const sheet = drawingSize(d.svg, d.set);
    const s: Snapshot = { id: snapshotId(at), at, set: d.set, stats: d.stats, sheet, thumb: await thumbnail(d.svg, sheet) };
    await loading.current;
    if (current.current.length >= SNAPSHOTS_MAX) throw new DesignError(`The filmstrip holds ${SNAPSHOTS_MAX}. Remove one to keep another.`);
    const next = [...current.current, s];
    update(next);
    await saveSnapshot(s, d, next);
    return s;
  }

  async function keep(result: RenderResult, now: Settings, picture: Picture | null, art: StoredArt | null): Promise<void> {
    if (current.current.length >= SNAPSHOTS_MAX) return;
    const set = { ...result.drawn, pens: now.pens, background: now.background, customBackground: now.customBackground };
    await task(() => add({
      set,
      svg: result.svg,
      picture: picture?.id === set.image ? picture : null,
      art: set.art && art?.id === set.art ? art : null,
      stats: drawingStats(result, set),
    }), 'That drawing couldn’t be kept.');
  }

  function remove(id: string): void {
    const gone = current.current.find((s) => s.id === id);
    if (!gone) return;
    const next = current.current.filter((s) => s.id !== id);
    update(next);
    if (selectedId === id) setSelectedId(null);
    void removeSnapshot(gone, next);
  }

  async function take(id: string): Promise<Design | null> {
    const s = current.current.find((x) => x.id === id);
    if (!s) return null;
    return task(async () => {
      const files = await snapshotFiles(s);
      if (s.set.image && !files.picture) throw new DesignError('This snapshot’s picture is no longer stored in this browser.');
      return { set: s.set, ...files, svg: null, at: s.at, stats: s.stats };
    }, 'That snapshot couldn’t be read.');
  }

  async function exportOne(id: string): Promise<void> {
    const s = current.current.find((x) => x.id === id);
    if (!s) return;
    await task(async () => {
      const [files, svg] = await Promise.all([snapshotFiles(s), snapshotSvg(s.id)]);
      const blob = await packDesign({ set: s.set, ...files, svg, at: s.at, stats: s.stats });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `floating-input-${slug(boardName(s.set))}-${s.set.seed}-design.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'That snapshot couldn’t be exported.');
  }

  async function importFile(file: File): Promise<Design | null> {
    return task(async () => {
      const d = await unpackDesign(file);
      if (d.svg && current.current.length < SNAPSHOTS_MAX) {
        const s = await add({ ...d, svg: d.svg, stats: d.stats ?? { likeness: null, ink: 0, lifts: 0, seconds: 0 } });
        setSelectedId(s.id);
      }
      return d;
    }, 'That file couldn’t be read.');
  }

  return {
    list,
    selected,
    compare: shown && selected && shown.id === selected.id ? { shown, mode, at: selected.at } : null,
    mode,
    setMode,
    select: setSelectedId,
    busy: busy > 0,
    error,
    full: list.length >= SNAPSHOTS_MAX,
    keep,
    remove,
    take,
    exportOne,
    importFile,
  };
}
