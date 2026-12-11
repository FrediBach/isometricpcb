import type { Settings } from '../settings';

/** Recent drawing settings, with one entry per edit or continuous gesture. */
export class SettingsHistory {
  private past: Settings[] = [];
  private future: Settings[] = [];
  private group?: keyof Settings;

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  endGesture() { this.group = undefined; }

  record(previous: Settings, group?: keyof Settings) {
    if (!group || this.group !== group) {
      this.past.push(previous);
      if (this.past.length > 100) this.past.shift();
    }
    this.group = group;
    this.future.length = 0;
  }

  step(current: Settings, direction: 'undo' | 'redo') {
    const undo = direction === 'undo';
    const next = (undo ? this.past : this.future).pop();
    if (next) (undo ? this.future : this.past).push(current);
    this.endGesture();
    return next;
  }
}
