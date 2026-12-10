import { useState } from 'react';
import type { MaskEditing } from '../components/mask-editor';
import type { PinEditing } from '../components/pin-layer';
import type { PictureMap } from '../image-map';
import { edgeStart, isEdge, newPin, PINS_MAX, SEED_MAX, type PinKindId, type PinOutcomes } from '../image-pins';
import type { Settings } from '../settings';
import type { Change } from './settings-context';

/** What is being edited over the preview, one mask, pin or title at a time, and how the panels change it. */
export function useEditing(set: Settings, change: Change, map: PictureMap | null, area: [number, number, number, number], outcomes: PinOutcomes | undefined) {
  const [maskId, setMaskId] = useState<string | null>(null);
  const [pinId, setPinId] = useState<string | null>(null);

  const [movingTitle, setMovingTitle] = useState(false);

  const selectMask = (id: string | null) => {
    setMaskId(id);
    if (id) {
      setPinId(null);
      setMovingTitle(false);
    }
  };
  const selectPin = (id: string | null) => {
    setPinId(id);
    if (id) {
      setMaskId(null);
      setMovingTitle(false);
    }
  };
  const editTitle = (active: boolean) => {
    if (active) {
      setMaskId(null);
      setPinId(null);
    }
    setMovingTitle(active);
  };
  const clear = () => {
    setMaskId(null);
    setPinId(null);
    setMovingTitle(false);
  };

  const masking: MaskEditing | null = map && maskId && set.imageMasks.some((m) => m.id === maskId)
    ? { masks: set.imageMasks, selected: maskId, map, rect: area, onChange: (masks) => change('imageMasks', masks), onDone: () => selectMask(null) }
    : null;
  const pinning: PinEditing | null = map && pinId && set.imagePins.some((p) => p.id === pinId)
    ? { pins: set.imagePins, selected: pinId, map, outcomes, onChange: (pins) => change('imagePins', pins), onSelect: selectPin }
    : null;

  // A new pin of a kind, in the middle of what shows or on the board's edge, selected. A seed pin starts with a seed of its own.
  const addPin = map && set.imagePins.length < PINS_MAX
    ? (kind: PinKindId) => {
      const [x0, y0, x1, y1] = map.visible;
      const [x, y] = isEdge(kind) && map.edge ? edgeStart(set.imagePins, map) : [(x0 + x1) / 2 / map.w, (y0 + y1) / 2 / map.h];
      const pin = newPin(kind, set.imagePins, x, y, 1 + Math.floor(Math.random() * SEED_MAX));
      change('imagePins', [...set.imagePins, pin]);
      selectPin(pin.id);
    }
    : undefined;

  return { maskId, pinId, movingTitle, editTitle, selectMask, selectPin, clear, masking, pinning, addPin };
}
