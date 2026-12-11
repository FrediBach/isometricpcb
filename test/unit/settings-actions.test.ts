import { describe, expect, it } from 'vitest';
import { randomFields, randomize } from '../../src/app/randomize';
import { SettingsHistory } from '../../src/app/settings-history';
import { validate } from '../../src/app/model';
import { DEFAULT_SETTINGS } from '../../src/settings';

describe('drawing settings actions', () => {
  it('rolls only the unlocked field and keeps manual edits', () => {
    const initial = { ...DEFAULT_SETTINGS, seed: 314, boardName: 'Switchboard' };
    const locks = new Set(randomFields);
    expect(randomize(initial, locks)).toEqual(initial);
    locks.delete('tilt');
    expect(randomize(initial, locks, () => 0)).toEqual({ ...initial, tilt: 20 });
  });

  it('rolls settings within their supported ranges, including the log dials', () => {
    for (const value of [0, 0.5, 0.999999]) {
      const next = randomize(DEFAULT_SETTINGS, new Set(), () => value);
      expect(validate(next)).toEqual(next);
    }
  });

  it('undoes gestures as a unit, redoes the exact roll, and branches on edit', () => {
    const history = new SettingsHistory();
    const initial = DEFAULT_SETTINGS;
    const dragged = { ...initial, density: 1 };
    history.record(initial, 'density');
    history.record({ ...initial, density: 0.3 }, 'density');
    history.endGesture();
    const rolled = randomize(dragged, new Set());
    history.record(dragged);
    expect(history.step(rolled, 'undo')).toBe(dragged);
    expect(history.step(dragged, 'redo')).toBe(rolled);
    expect(history.step(rolled, 'undo')).toBe(dragged);
    expect(history.step(dragged, 'undo')).toBe(initial);
    expect(history.canUndo).toBe(false);
    history.record(initial, 'tilt');
    expect(history.canRedo).toBe(false);
  });
});
