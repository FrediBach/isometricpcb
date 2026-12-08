import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { UnreadableArt } from '../art';
import { loadArt, readArt, saveArt, type StoredArt } from './art-store';

export type ArtworkState = {
  /** The artwork `id` names, once it is on hand. */
  art: StoredArt | null;
  /** An object URL of its SVG, for a thumbnail: shown in an image, so nothing in it runs. */
  url: string | null;
  /** Whether it is stored in this browser; false while it loads too. */
  missing: boolean;
  reading: boolean;
  /** Why the last file chosen couldn't be used. */
  error: string;
  /** The artwork on hand right now, for the renderer, which reads it outside React. */
  current: () => StoredArt | null;
  /** Read and keep an SVG file; resolves to it, or null if it couldn't be used. */
  choose: (file: File) => Promise<StoredArt | null>;
};

/** The board art with id `id`, loaded from storage when the id changes, plus a way to choose a new one. `onLoaded` runs when a stored one arrives. */
export function useArtwork(id: string, onLoaded: () => void): ArtworkState {
  const [art, setArt] = useState<StoredArt | null>(null);
  const [missing, setMissing] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState<{ id: string; url: string } | null>(null);
  const ref = useRef<StoredArt | null>(null);
  const loaded = useEffectEvent(onLoaded);
  const current = useCallback(() => ref.current, []);

  useEffect(() => {
    if (!id || ref.current?.id === id) return;
    let cancelled = false;
    void loadArt(id).then((a) => {
      if (cancelled) return;
      if (!a) {
        setMissing(id);
        return;
      }
      ref.current = a;
      setArt(a);
      loaded();
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!art) return;
    const u = URL.createObjectURL(new Blob([art.svg], { type: 'image/svg+xml' }));
    setUrl({ id: art.id, url: u });
    return () => URL.revokeObjectURL(u);
  }, [art]);

  async function choose(file: File): Promise<StoredArt | null> {
    setReading(true);
    setError('');
    try {
      const a = await readArt(file);
      void saveArt(a);
      ref.current = a;
      setArt(a);
      return a;
    } catch (e) {
      setError(e instanceof UnreadableArt ? e.message : 'That SVG couldn’t be read.');
      return null;
    } finally {
      setReading(false);
    }
  }

  const here = art?.id === id ? art : null;
  return { art: here, url: here && url?.id === here.id ? url.url : null, missing: !!id && !here && missing === id, reading, error, current, choose };
}
