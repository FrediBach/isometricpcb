import { createContext, use } from 'react';
import type { Settings } from '../settings';

import type { RandomField } from './randomize';

export type Change = <K extends keyof Settings>(key: K, value: Settings[K], fromSlider?: boolean) => void;

/** The current settings and the one function every control uses to change them. */
export const SettingsContext = createContext<{ set: Settings; change: Change; locks: ReadonlySet<RandomField>; toggleLock: (field: RandomField) => void } | null>(null);

export function useSettings() {
  const ctx = use(SettingsContext);
  if (!ctx) throw new Error('useSettings needs a SettingsContext provider');
  return ctx;
}
