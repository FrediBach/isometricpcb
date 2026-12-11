import { useCallback, useState } from 'react';
import type { Views } from '../components/stage';

const NO_VIEWS: Views = { overlay: false, squint: false, plan: false, rehearse: false, snapshots: false };

/** The preview's views, all off at first, and the pen shown alone, if any. */
export function useViews() {
  const [views, setViews] = useState<Views>(NO_VIEWS);
  const setView = useCallback((view: keyof Views, on: boolean) => setViews((v) => ({ ...v, [view]: on })), []);
  // A pen chosen in the stats footer, shown alone.
  const [solo, setSolo] = useState<number | null>(null);
  return { views, setView, solo, setSolo };
}
